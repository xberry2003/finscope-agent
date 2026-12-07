import { Agent, type AgentMessage, type AgentTool } from "@earendil-works/pi-agent-core";
import type { ModelAdapter } from "./model.ts";
import type { Run, Session, Metrics, Terminal } from "./sessions.ts";

export type ToolProjection = (tool: string, args: unknown) => object;
export type Budgets = { modelCalls: number; toolCalls: number; timeoutMs: number };

function saveHistory(session: Session, messages: AgentMessage[], offset: number) {
  const group = messages.filter(message => message.role !== "system").slice(offset);
  if (!group.length) return;
  session.history.push(group);
  while (session.history.length > 4 || JSON.stringify(session.history).length > 65_536) session.history.shift();
}

export async function executeRun(
  run: Run, session: Session, adapter: ModelAdapter, tools: AgentTool[], systemPrompt: string,
  budgets: Budgets, projectArgs: ToolProjection, redact: (text: string) => string,
) {
  const metrics: Metrics = { modelCalls: 0, toolCalls: 0, firstStreamMs: null, durationMs: 0, usage: null };
  const initialMessages = session.history.flat();
  const toolIds = new Set<string>();
  let failure: string | undefined;
  const agent = new Agent({
    initialState: { model: adapter.model, systemPrompt, tools, messages: initialMessages, thinkingLevel: "off" },
    toolExecution: "sequential",
    streamFn: (model, context, options) => {
      run.controller.signal.throwIfAborted();
      metrics.modelCalls++;
      return adapter.streamFn(model, context, options);
    },
    finishTurn: ({ message }) => {
      if (metrics.modelCalls >= budgets.modelCalls && message.stopReason === "toolUse") {
        run.stop("MODEL_BUDGET");
        return { action: "end" };
      }
    },
  });
  const abort = () => agent.abort();
  run.controller.signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => run.stop("RUN_TIMEOUT"), budgets.timeoutMs);
  const unsubscribe = agent.subscribe((event) => {
    if (run.controller.signal.aborted) return;
    if (event.type === "message_end" && event.message.role === "assistant") {
      const { code, usage } = adapter.snapshot();
      if (event.message.stopReason === "error" || event.message.stopReason === "aborted") failure = code;
      if (usage) {
        metrics.usage ??= { input: 0, output: 0, total: 0, reportedCalls: 0 };
        metrics.usage.input += usage.input;
        metrics.usage.output += usage.output;
        metrics.usage.total += usage.total;
        metrics.usage.reportedCalls++;
      }
    }
    if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
      metrics.firstStreamMs ??= Math.round(performance.now() - run.started);
      const delta = redact(event.assistantMessageEvent.delta);
      if (run.text.length + delta.length > 16_384) run.stop("TEXT_BUDGET");
      else run.emit("text_delta", { delta });
    }
    if (event.type === "tool_execution_start") {
      if (metrics.toolCalls >= budgets.toolCalls) {
        run.stop("TOOL_BUDGET");
        return;
      }
      metrics.firstStreamMs ??= Math.round(performance.now() - run.started);
      const { toolName, toolCallId, args } = event;
      const known = tools.some(tool => tool.name === toolName);
      metrics.toolCalls++;
      toolIds.add(toolCallId);
      run.emit("tool_started", { toolName: known ? toolName : "unknown_tool", toolCallId, args: projectArgs(toolName, args), status: "running" });
    }
    if (event.type === "tool_execution_end" && toolIds.delete(event.toolCallId)) {
      const { toolCallId, durationMs, isError, result } = event;
      const publicResult = result.details?.data_mode === "mock" ? result.details : undefined;
      run.emit("tool_finished", {
        toolCallId, durationMs, result: publicResult,
        status: isError ? "error" : result.details?.status === "no_data" ? "no_data" : "ok",
        code: isError ? publicResult?.code ?? "TOOL_REJECTED" : undefined,
      });
    }
  });

  let status: Terminal = "failed";
  try {
    run.controller.signal.throwIfAborted();
    await agent.prompt(run.prompt);
    if (!failure && agent.state.errorMessage) failure = adapter.snapshot().code;
    if (!run.controller.signal.aborted && !failure && run.text.trim()) {
      saveHistory(session, agent.state.messages, initialMessages.length);
      status = "completed";
    } else if (!failure && !run.abortCode) failure = "MODEL_NO_TEXT";
  } catch {
    failure ??= "AGENT_FAILED";
  } finally {
    unsubscribe();
    clearTimeout(timer);
    run.controller.signal.removeEventListener("abort", abort);
    if (run.abortCode) {
      failure = run.abortCode;
      status = failure === "CANCELLED" ? "cancelled" : failure === "RUN_TIMEOUT" ? "timed_out" : "budget_exceeded";
    }
    for (const toolCallId of toolIds) run.emit("tool_finished", { toolCallId, status: "error", code: failure ?? "TOOL_INTERRUPTED" });
    metrics.durationMs = Math.round(performance.now() - run.started);
    session.active = undefined;
    session.touched = Date.now();
    run.finish(status, metrics, failure);
  }
}
