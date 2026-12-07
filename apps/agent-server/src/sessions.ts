import { randomUUID } from "node:crypto";
import type { AgentMessage } from "@earendil-works/pi-agent-core";

export type Terminal = "completed" | "failed" | "cancelled" | "timed_out" | "budget_exceeded";
type EventName = "accepted" | "text_delta" | "tool_started" | "tool_finished" | "run_finished";
export type RunEvent = { type: EventName; runId: string; sequence: number; timestamp: string; data: Record<string, unknown> };
export type Metrics = {
  modelCalls: number; toolCalls: number; firstStreamMs: number | null; durationMs: number;
  usage: { input: number; output: number; total: number; reportedCalls: number } | null;
};

export class Run {
  readonly id = randomUUID();
  readonly controller = new AbortController();
  readonly started = performance.now();
  readonly events: RunEvent[] = [];
  readonly subscribers = new Set<(event: RunEvent) => void>();
  readonly tools = new Map<string, Record<string, unknown>>();
  status: "running" | Terminal = "running";
  sequence = 0;
  text = "";
  code?: string;
  finishedAt?: number;
  metrics?: Metrics;
  abortCode?: string;
  readonly prompt: string;
  readonly sessionId: string;
  readonly requestId: string;
  readonly contextKey?: string;

  constructor(prompt: string, sessionId: string, requestId: string, contextKey?: string) {
    this.prompt = prompt;
    this.sessionId = sessionId;
    this.requestId = requestId;
    this.contextKey = contextKey;
    this.emit("accepted", { status: "running" });
  }

  stop(code: string) {
    if (!this.controller.signal.aborted && this.status === "running") {
      this.abortCode = code;
      this.controller.abort();
    }
  }

  emit(type: EventName, data: Record<string, unknown>) {
    if (type === "text_delta") this.text += String(data.delta);
    if (type === "tool_started" || type === "tool_finished") {
      const id = String(data.toolCallId);
      this.tools.set(id, { ...this.tools.get(id), ...data });
    }
    const event = { type, runId: this.id, sequence: ++this.sequence, timestamp: new Date().toISOString(), data };
    this.events.push(event);
    if (this.events.length > 256) this.events.shift();
    for (const subscriber of this.subscribers) subscriber(event);
  }

  finish(status: Terminal, metrics: Metrics, code?: string) {
    if (this.status !== "running") return;
    this.status = status;
    this.finishedAt = Date.now();
    this.code = code;
    this.metrics = metrics;
    this.emit("run_finished", { status, code, metrics });
  }

  snapshot() {
    return {
      runId: this.id, sessionId: this.sessionId, status: this.status, text: this.text,
      code: this.code, metrics: this.metrics, sequence: this.sequence, tools: [...this.tools.values()],
    };
  }
}

export type Session = {
  id: string; owner: string; runs: Map<string, string>; history: AgentMessage[][];
  active?: string; touched: number;
};

export class Sessions {
  private readonly sessions = new Map<string, Session>();
  readonly runs = new Map<string, Run>();
  private readonly ttl = 30 * 60 * 1000;

  create(owner: string) {
    if (this.sessions.size >= 32) return;
    const session: Session = { id: randomUUID(), owner, runs: new Map(), history: [], touched: Date.now() };
    this.sessions.set(session.id, session);
    return session;
  }

  get(id: string, owner: string) {
    const session = this.sessions.get(id);
    if (session?.owner === owner) {
      session.touched = Date.now();
      return session;
    }
  }

  add(session: Session, prompt: string, requestId: string, contextKey?: string) {
    if (session.runs.size >= 12) {
      const oldest = session.runs.entries().next().value;
      if (oldest) {
        session.runs.delete(oldest[0]);
        this.runs.delete(oldest[1]);
      }
    }
    const run = new Run(prompt, session.id, requestId, contextKey);
    session.active = run.id;
    session.runs.set(requestId, run.id);
    this.runs.set(run.id, run);
    return run;
  }

  prune() {
    const cutoff = Date.now() - this.ttl;
    for (const [id, session] of this.sessions) {
      if (!session.active && session.touched < cutoff) {
        for (const runId of session.runs.values()) this.runs.delete(runId);
        this.sessions.delete(id);
      }
    }
    for (const [id, run] of this.runs) {
      if (run.finishedAt !== undefined && run.finishedAt < cutoff) {
        this.runs.delete(id);
        this.sessions.get(run.sessionId)?.runs.delete(run.requestId);
      }
    }
  }
}
