import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { bindings, origin } from "../../../scripts/dev-config.mjs";
import { executeRun, type Budgets } from "./agent-run.ts";
import { Sessions, type Run, type RunEvent } from "./sessions.ts";
import { createMimoAdapter, type ModelAdapter } from "./model.ts";
import { getModelConfig } from "./config.ts";
import { createPocTools, publicToolArgs } from "./tools/poc-tools.ts";
import { createWorkbenchTool, resolveWorkbenchContext, workbenchPrompt } from "./tools/workbench.ts";

const prompt = `你是 FinScope Agent 的技术验证助手。所有企业、金额、比例及证据均为虚构测试数据。
根据用户任务自主选择工具。需要排名和详情时，查询排名后根据实际排名的企业 ID 查询详情。
不要编造事实、数值或证据。使用工具给出的数值及单位。没有数据、参数不全或工具失败时如实说明。
用户只需要排名时不额外查询详情。任务完成后停止调用工具。用简洁中文回答并标注虚构测试数据。`;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
type Settings = { baseUrl: string; timeoutMs: number };
export type PocOptions = { adapter?: () => ModelAdapter; budgets?: Budgets; activeRuns?: number };

function envLimit(name: string, fallback: number, max: number) {
  const n = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(n) || n < 1 || n > max) throw new Error(`Invalid ${name}`);
  return n;
}

function sendEvents(request: IncomingMessage, response: ServerResponse, run: Run, url: URL) {
  const last = request.headers["last-event-id"] ?? url.searchParams.get("after") ?? "0";
  const after = typeof last === "string" && /^\d{1,9}$/.test(last) ? Number(last) : 0;
  if (after < (run.events[0]?.sequence ?? 1) - 1 || after > run.sequence) {
    response.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store",
    });
    response.end('event: error\ndata: {"code":"REPLAY_GAP"}\n\n');
    return;
  }
  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform",
    "x-accel-buffering": "no",
  });
  response.flushHeaders();

  const write = (event: RunEvent) => {
    if (response.destroyed || response.writableEnded) return;
    if (response.writableLength > 131_072) return response.destroy();
    response.write(`id: ${event.sequence}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    if (event.type === "run_finished") response.end();
  };
  for (const event of run.events) if (event.sequence > after) write(event);
  if (run.status !== "running") {
    if (!response.writableEnded) response.end();
    return;
  }
  const heartbeat = setInterval(() => response.write(": heartbeat\n\n"), 12_000);
  run.subscribers.add(write);
  response.once("close", () => {
    run.subscribers.delete(write);
    clearInterval(heartbeat);
  });
}

async function readSubmission(request: IncomingMessage) {
  const contentType = request.headers["content-type"]?.split(";")[0].trim();
  if (contentType !== "application/json") return;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 8192) {
      request.resume();
      return;
    }
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (typeof value?.prompt === "string" && value.prompt.trim() && value.prompt.length <= 2000 &&
        typeof value.requestId === "string" && uuid.test(value.requestId)) {
      const context = resolveWorkbenchContext(value.context);
      if (value.context !== undefined && !context) return;
      return { prompt: value.prompt.trim(), requestId: value.requestId, context };
    }
  } catch {
    return;
  }
}

export function createPocApi(settings: Settings, options: PocOptions = {}) {
  const sessions = new Sessions();
  const tools = createPocTools(settings.baseUrl, settings.timeoutMs);
  const budgets = options.budgets ?? {
    modelCalls: envLimit("MAX_MODEL_CALLS", 8, 16), toolCalls: envLimit("MAX_TOOL_CALLS", 6, 12),
    timeoutMs: envLimit("RUN_TIMEOUT_SECONDS", 90, 180) * 1000,
  };
  const activeLimit = options.activeRuns ?? envLimit("MAX_ACTIVE_RUNS", 1, 4);
  const webOrigin = origin(bindings.web);
  let active = 0;

  return async (request: IncomingMessage, response: ServerResponse, rawPath: string) => {
    if (!/^\/api\/(?:sessions|runs|poc)(?:\/|$)/.test(rawPath)) return false;
    const send = (status: number, body: object) => {
      response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      response.end(JSON.stringify(body));
      return true;
    };
    const method = request.method;
    const host = request.headers.host ?? "";
    if (!/^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/.test(host) ||
        (request.headers.origin && request.headers.origin !== webOrigin && request.headers.origin !== `http://${host}`) ||
        request.headers["sec-fetch-site"] === "cross-site") return send(403, { code: "ORIGIN_REJECTED" });
    sessions.prune();
    const path = rawPath.split("/").slice(2);
    const cookie = request.headers.cookie?.match(/(?:^|;\s*)finscope_poc=([\w-]+)(?:;|$)/)?.[1];
    const owner = cookie && uuid.test(cookie) ? cookie : undefined;

    if (method === "GET" && rawPath === "/api/poc/config") {
      let model: string | null = null;
      try { model = getModelConfig().model; } catch { /* The PoC can display missing setup. */ }
      return send(200, { model, phase: "STEP 02", dataMode: "mock" });
    }
    if (method === "POST" && rawPath === "/api/sessions") {
      const browser = owner ?? randomUUID();
      const session = sessions.create(browser);
      if (!session) return send(429, { code: "SESSION_CAPACITY" });
      if (!owner) response.setHeader("Set-Cookie", `finscope_poc=${browser}; Path=/api; HttpOnly; SameSite=Strict`);
      return send(201, { sessionId: session.id });
    }
    if (method === "POST" && path[0] === "sessions" && path[2] === "runs" && path.length === 3) {
      const submission = await readSubmission(request);
      if (!submission) return send(400, { code: "INVALID_SUBMISSION" });
      const session = owner && sessions.get(path[1], owner);
      if (!session) return send(404, { code: "SESSION_NOT_FOUND" });
      const priorId = session.runs.get(submission.requestId);
      const prior = priorId && sessions.runs.get(priorId);
      if (prior) return prior.prompt === submission.prompt && prior.contextKey === submission.context?.key
        ? send(202, { runId: prior.id }) : send(409, { code: "REQUEST_CONFLICT" });
      if (session.active || active >= activeLimit) return send(409, { code: "RUN_BUSY" });

      let adapter: ModelAdapter;
      let key = "";
      try {
        if (options.adapter) adapter = options.adapter();
        else {
          const modelSettings = getModelConfig();
          key = modelSettings.apiKey;
          adapter = createMimoAdapter(modelSettings);
        }
      } catch {
        return send(503, { code: "MODEL_NOT_CONFIGURED" });
      }
      const { context } = submission;
      const run = sessions.add(session, submission.prompt, submission.requestId, context?.key);
      const runTools = context ? [...tools, createWorkbenchTool(context)] : tools;
      const runPrompt = context ? workbenchPrompt(context) : prompt;
      active++;
      setImmediate(() => {
        void executeRun(run, session, adapter, runTools, runPrompt, budgets, publicToolArgs,
          text => key ? text.replaceAll(key, "[redacted]") : text).catch(() => {
          session.active = undefined;
          run.finish("failed", { modelCalls: 0, toolCalls: 0, firstStreamMs: null, durationMs: Math.round(performance.now() - run.started), usage: null }, "AGENT_FAILED");
        }).finally(() => { active--; });
      });
      return send(202, { runId: run.id });
    }
    if (path[0] === "runs" && uuid.test(path[1] ?? "")) {
      const run = sessions.runs.get(path[1]);
      if (!run || !owner || !sessions.get(run.sessionId, owner)) return send(404, { code: "RUN_NOT_FOUND" });
      if (method === "GET" && path.length === 2) return send(200, run.snapshot());
      if (method === "POST" && path[2] === "cancel" && path.length === 3) {
        run.stop("CANCELLED");
        return send(202, { runId: run.id, status: run.status });
      }
      if (method === "GET" && path[2] === "events" && path.length === 3) {
        if (run.subscribers.size >= 4) return send(429, { code: "SUBSCRIBER_CAPACITY" });
        sendEvents(request, response, run, new URL(request.url ?? "/", "http://127.0.0.1"));
        return true;
      }
    }
    return send(404, { code: "NOT_FOUND" });
  };
}
