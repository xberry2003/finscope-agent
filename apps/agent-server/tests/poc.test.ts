import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server, type IncomingMessage } from "node:http";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createFauxCore, fauxAssistantMessage, fauxToolCall, type FauxResponseStep } from "@earendil-works/pi-ai";
import { createAgentServer } from "../src/server.ts";
import type { PocOptions } from "../src/poc-api.ts";
import { createMimoAdapter } from "../src/model.ts";
import { bindings, origin as bindingOrigin } from "../../../scripts/dev-config.mjs";

const rank = { market_code: "DE", fiscal_year: 2024, sort_by: "revenue_ratio", top_k: 1 };
const detail = { market_code: "DE", fiscal_year: 2024, company_id: "MOCK-003" };
const row = { ...detail, company_name: "测试企业C", regional_revenue: 2_000_000,
  total_revenue: 5_000_000, revenue_ratio: "40.00", currency: "CNY", unit: "元", evidence_id: "MOCK-E-3-DE-2024" };
const evidence = { evidence_id: row.evidence_id, source_document: "虚构证据占位 2024", pdf_page: 13, placeholder: true };
const result = { status: "ok", data_mode: "mock", data: [row], evidence: [evidence] };

async function listen(t: TestContext, server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    return new Promise<void>(resolve => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}

async function json(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString());
}

async function fixture(t: TestContext, mode: "ok" | "slow" | "invalid" = "ok") {
  const seen: { url?: string; body: unknown }[] = [];
  let cancelled = false;
  const origin = await listen(t, createServer(async (request, response) => {
    seen.push({ url: request.url, body: await json(request) });
    if (mode === "slow") {
      response.once("close", () => { cancelled = true; });
      return;
    }
    response.writeHead(200, { "content-type": mode === "invalid" ? "text/html" : "application/json" });
    response.end(mode === "invalid" ? "<html>" : JSON.stringify(result));
  }));
  return { origin, seen, isCancelled: () => cancelled };
}

function faux(steps: FauxResponseStep[]) {
  return () => {
    const model = createFauxCore({ tokensPerSecond: 10_000 });
    model.setResponses(steps);
    return { model: model.getModel(), streamFn: model.streamSimple, snapshot: () => ({ code: "MODEL_UNAVAILABLE", usage: null }) };
  };
}

function client(origin: string) {
  let cookie: string | undefined;
  return async (path: string, method = "GET", payload?: object, headers?: Record<string, string>) => {
    const response = await fetch(origin + path, {
      method, signal: AbortSignal.timeout(6000),
      headers: { ...(cookie ? { cookie } : {}), ...(payload ? { "content-type": "application/json" } : {}), ...headers },
      body: payload && JSON.stringify(payload),
    });
    cookie ??= response.headers.get("set-cookie")?.split(";")[0];
    return response;
  };
}
type Client = ReturnType<typeof client>;

async function server(t: TestContext, finance: string, options: PocOptions, timeoutMs = 1000) {
  return listen(t, await createAgentServer({ host: "127.0.0.1", port: 0, baseUrl: finance, timeoutMs, environment: "test" }, options));
}

async function session(request: Client) {
  const response = await request("/api/sessions", "POST");
  assert.equal(response.status, 201);
  return (await response.json()).sessionId as string;
}

async function start(request: Client, sessionId: string, prompt = "offline test", requestId = randomUUID()) {
  const response = await request(`/api/sessions/${sessionId}/runs`, "POST", { prompt, requestId });
  assert.equal(response.status, 202);
  return (await response.json()).runId as string;
}

async function events(request: Client, id: string, headers?: Record<string, string>) {
  const response = await request(`/api/runs/${id}/events`, "GET", undefined, headers);
  assert.equal(response.status, 200);
  return (await response.text()).split("\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
}

async function snapshot(request: Client, id: string) {
  const response = await request(`/api/runs/${id}`);
  assert.equal(response.status, 200);
  return response.json();
}

const useRank = (args: Record<string, unknown> = rank, id = "call_rank") =>
  fauxAssistantMessage(fauxToolCall("query_test_companies", args as typeof rank, { id }), { stopReason: "toolUse" });

test("workbench SSE uses server-resolved panel facts and binds context to idempotency", async t => {
  const finance = await fixture(t);
  const request = client(await server(t, finance.origin, { adapter: faux([
    fauxAssistantMessage(fauxToolCall("get_workbench_panel", {}, { id: "panel" }), { stopReason: "toolUse" }),
    context => {
      const result = context.messages.at(-1);
      assert.ok(result?.role === "toolResult" && result.content[0].type === "text");
      const panel = JSON.parse(result.content[0].text);
      assert.equal(panel.company, "澄海精工");
      assert.equal(panel.fiscalYear, 2024);
      assert.equal(panel.selectedRegion, "DE");
      assert.equal(panel.subtotal, 900);
      assert.deepEqual(panel.markets.find((market: { id: string }) => market.id === "DE"), {
        id: "DE", name: "德国", disclosure: "已披露", revenue: 156, dependence: "7.8%",
        source: { report: "虚构年报 2024", page: 38 },
      });
      assert.equal(panel.markets.find((market: { id: string }) => market.id === "ZA").revenue, null);
      assert.equal(panel.markets.find((market: { id: string }) => market.id === "AU").revenue, 0);
      return fauxAssistantMessage("德国市场收入 **156 人民币百万元**");
    },
  ]) }));
  const id = await session(request);
  const path = `/api/sessions/${id}/runs`;
  const body = { prompt: "当前市场收入", requestId: randomUUID(), context: { companyId: "chenghai", year: 2024, region: "DE" } };
  assert.equal((await request(path, "POST", { ...body, context: { ...body.context, year: 2000 } })).status, 400);
  const accepted = await request(path, "POST", body);
  assert.equal(accepted.status, 202);
  const { runId } = await accepted.json();
  const streamed = await events(request, runId);
  assert.equal(streamed.at(-1).data.status, "completed");
  assert.equal(streamed.find(event => event.type === "tool_started").data.toolName, "get_workbench_panel");
  assert.ok(streamed.some(event => event.type === "text_delta"));
  assert.equal((await request(path, "POST", { ...body, context: { ...body.context, region: "US" } })).status, 409);
  assert.deepEqual(finance.seen, []);
});

test("Pi faux selects details from rank result and preserves Tool Result IDs and replay", async t => {
  const finance = await fixture(t);
  const request = client(await server(t, finance.origin, { adapter: faux([
    useRank(),
    context => {
      const last = context.messages.at(-1);
      assert.ok(last?.role === "toolResult");
      assert.equal(last.toolCallId, "call_rank");
      assert.equal(last.content[0].type, "text");
      const first = JSON.parse(last.content[0].text).data[0];
      return fauxAssistantMessage(fauxToolCall("get_test_company_details", { ...detail, company_id: first.company_id }, { id: "call_details" }), { stopReason: "toolUse" });
    },
    context => {
      const last = context.messages.at(-1);
      assert.ok(last?.role === "toolResult");
      assert.equal(last.toolCallId, "call_details");
      return fauxAssistantMessage("offline fixture complete");
    },
  ]) }));
  const owner = await session(request);
  const requestId = randomUUID();
  const id = await start(request, owner, "offline test", requestId);
  const stream = await events(request, id);
  assert.deepEqual(stream.map(event => event.sequence), stream.map((_, i) => i + 1));
  assert.equal(stream.filter(event => event.type === "run_finished").length, 1);
  const run = await snapshot(request, id);
  assert.equal(run.status, "completed");
  assert.equal(run.metrics.modelCalls, 3);
  assert.equal(run.metrics.usage, null);
  assert.deepEqual(run.tools[1].args, detail);
  assert.deepEqual(run.tools[1].result.data, [row]);
  assert.deepEqual(finance.seen, [{ url: "/internal/poc/rank-companies", body: rank }, { url: "/internal/poc/company-details", body: detail }]);
  assert.equal(await start(request, owner, "offline test", requestId), id);
  assert.deepEqual(await events(request, id, { "Last-Event-ID": "2" }), stream.slice(2));
  assert.deepEqual(await events(request, id, { "Last-Event-ID": "9999" }), [{ code: "REPLAY_GAP" }]);
});

test("Pi invalid parameters are rejected before FastAPI; tool fault still allows an answer", async t => {
  const finance = await fixture(t, "invalid");
  const request = client(await server(t, finance.origin, { adapter: faux([
    useRank({ ...rank, fiscal_year: "wrong" }), useRank(rank, "call_second"), fauxAssistantMessage("offline error acknowledged"),
  ]) }));
  const id = await start(request, await session(request));
  await events(request, id);
  const run = await snapshot(request, id);
  assert.equal(run.status, "completed");
  assert.equal(finance.seen.length, 1);
  assert.deepEqual(run.tools.map((tool: { code?: string }) => tool.code), ["TOOL_REJECTED", "INVALID_RESPONSE"]);
});

for (const kind of ["cancel", "timeout", "budget"] as const) {
  test(`bounded run handles ${kind}`, async t => {
    const finance = await fixture(t, "slow");
    const request = client(await server(t, finance.origin, {
      adapter: faux([useRank(), fauxAssistantMessage("offline tool timeout handled")]),
      budgets: { modelCalls: kind === "budget" ? 1 : 8, toolCalls: 6, timeoutMs: 4000 },
    }, kind === "cancel" ? 3000 : 120));
    const id = await start(request, await session(request));
    if (kind === "cancel") {
      for (let attempts = 0; !finance.seen.length && attempts < 40; attempts++) await sleep(15);
      assert.equal(finance.seen.length, 1);
      assert.equal((await request(`/api/runs/${id}/cancel`, "POST")).status, 202);
    }
    const stream = await events(request, id);
    const run = await snapshot(request, id);
    assert.equal(stream.filter(event => event.type === "run_finished").length, 1);
    assert.equal(run.status, kind === "cancel" ? "cancelled" : kind === "budget" ? "budget_exceeded" : "completed");
    assert.equal(run.metrics.modelCalls, kind === "timeout" ? 2 : 1);
    if (kind === "timeout") assert.equal(run.tools[0].code, "UPSTREAM_TIMEOUT");
    for (let attempts = 0; !finance.isCancelled() && attempts < 20; attempts++) await sleep(10);
    assert.equal(finance.isCancelled(), true);
  });
}

test("session ownership, idempotency conflict and history isolation", async t => {
  const finance = await fixture(t);
  const origin = await server(t, finance.origin, { adapter: faux([context => {
    const users = context.messages.filter(message => message.role === "user");
    return fauxAssistantMessage(users.length === 1 ? "independent" : "has previous turn");
  }]) });
  const first = client(origin);
  const second = client(origin);
  assert.equal((await first("/api/sessions", "POST", undefined, { origin: "https://example.invalid" })).status, 403);
  assert.equal((await first("/api/sessions", "POST", undefined, { origin: bindingOrigin(bindings.web) })).status, 201);
  const sessionId = await session(first);
  const independent = await session(second);
  const requestId = randomUUID();
  const runId = await start(first, sessionId, "context A", requestId);
  await events(first, runId);
  assert.equal((await second(`/api/runs/${runId}`)).status, 404);
  assert.equal((await second(`/api/runs/${runId}/cancel`, "POST")).status, 404);
  assert.equal((await first(`/api/sessions/${sessionId}/runs`, "POST", { prompt: "changed", requestId })).status, 409);
  const follow = await start(first, sessionId);
  await events(first, follow);
  assert.equal((await snapshot(first, follow)).text, "has previous turn");
  const isolated = await start(second, independent);
  await events(second, isolated);
  assert.equal((await snapshot(second, isolated)).text, "independent");
});

test("tool budget stops a repeated lookup before the second HTTP request", async t => {
  const finance = await fixture(t);
  const request = client(await server(t, finance.origin, {
    adapter: faux([useRank(), useRank(rank, "call_repeated"), fauxAssistantMessage("unreachable")]),
    budgets: { modelCalls: 8, toolCalls: 1, timeoutMs: 3000 },
  }));
  const id = await start(request, await session(request));
  await events(request, id);
  const run = await snapshot(request, id);
  assert.equal(run.status, "budget_exceeded");
  assert.equal(run.code, "TOOL_BUDGET");
  assert.equal(run.metrics.modelCalls, 2);
  assert.equal(finance.seen.length, 1);
});

test("finance unavailable is returned as a tool fault, with a paired result", async t => {
  const closed = createServer();
  const address = await listen(t, closed);
  await new Promise<void>(resolve => closed.close(() => resolve()));
  const request = client(await server(t, address, {
    adapter: faux([useRank(), context => {
      const last = context.messages.at(-1);
      assert.ok(last?.role === "toolResult");
      assert.equal(last.toolCallId, "call_rank");
      assert.equal(last.isError, true);
      return fauxAssistantMessage("offline upstream fault handled");
    }]),
  }));
  const id = await start(request, await session(request));
  await events(request, id);
  const run = await snapshot(request, id);
  assert.equal(run.status, "completed");
  assert.equal(run.tools[0].code, "UPSTREAM_UNAVAILABLE");
});

test("whole-run timeout aborts an in-flight model request", async t => {
  const finance = await fixture(t);
  let forwarded = false;
  const protocol = await listen(t, createServer(() => { forwarded = true; }));
  const request = client(await server(t, finance.origin, {
    adapter: () => createMimoAdapter({ provider: "xiaomi-mimo", model: "mimo-local", baseUrl: protocol + "/v1", apiKey: "offline" }),
    budgets: { modelCalls: 8, toolCalls: 6, timeoutMs: 350 },
  }));
  const id = await start(request, await session(request));
  const stream = await events(request, id);
  const run = await snapshot(request, id);
  assert.equal(forwarded, true);
  assert.equal(run.status, "timed_out");
  assert.equal(run.code, "RUN_TIMEOUT");
  assert.equal(run.metrics.modelCalls, 1);
  assert.equal(stream.filter(event => event.type === "run_finished").length, 1);
});

test("local OpenAI protocol parses fragmented calls and pairs both tool results", async t => {
  const finance = await fixture(t);
  let turns = 0;
  const protocol = await listen(t, createServer(async (request, response) => {
    const payload = await json(request);
    const turn = ++turns;
    assert.equal(request.url, "/v1/chat/completions");
    assert.equal(payload.stream, true);
    if (turn >= 2) assert.equal(payload.messages.find((message: { role: string }) => message.role === "tool").tool_call_id, "call_alpha");
    if (turn === 3) assert.equal(payload.messages.at(-1).tool_call_id, "call_beta");
    response.writeHead(200, { "content-type": "text/event-stream" });
    function send(delta: object, finish_reason: string | null = null) {
      response.write(`data: ${JSON.stringify({ id: `local-${turn}`, model: "mimo-local", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    }
    if (turn <= 2) {
      const [head, tail] = [JSON.stringify(turn === 1 ? rank : detail).slice(0, 14), JSON.stringify(turn === 1 ? rank : detail).slice(14)];
      send({ role: "assistant", tool_calls: [{ index: 0, id: turn === 1 ? "call_alpha" : "call_beta", type: "function", function: { name: turn === 1 ? "query_test_companies" : "get_test_company_details", arguments: head } }] });
      send({ tool_calls: [{ index: 0, function: { arguments: tail } }] });
      send({}, "tool_calls");
    } else {
      send({ content: "local text stream" });
      send({}, "stop");
      response.write('data: {"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":3,"total_tokens":8}}\n\n');
    }
    response.end("data: [DONE]\n\n");
  }));
  const request = client(await server(t, finance.origin, {
    adapter: () => createMimoAdapter({ provider: "xiaomi-mimo", model: "mimo-local", baseUrl: protocol + "/v1", apiKey: "offline" }),
  }));
  const id = await start(request, await session(request));
  await events(request, id);
  const run = await snapshot(request, id);
  assert.equal(run.status, "completed");
  assert.equal(run.text, "local text stream");
  assert.deepEqual(run.tools.map((tool: { toolCallId: string }) => tool.toolCallId), ["call_alpha", "call_beta"]);
  assert.deepEqual(run.tools[1].args, detail);
  assert.equal(run.metrics.usage.total, 8);
  assert.equal(run.metrics.usage.reportedCalls, 1);
});

for (const kind of ["broken", "timeout", "auth"] as const) {
  test(`local model protocol handles ${kind}`, async t => {
    const finance = await fixture(t);
    const protocol = await listen(t, createServer((_, response) => {
      if (kind === "timeout") return;
      if (kind === "auth") { response.writeHead(401); response.end("private test body"); return; }
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end('data: {"id":"broken","choices":[{"index":0,"delta":{"content":"partial"}}]}\n\n');
    }));
    const request = client(await server(t, finance.origin, {
      adapter: () => createMimoAdapter({ provider: "xiaomi-mimo", model: "mimo-local", baseUrl: protocol + "/v1", apiKey: "offline" }, 150),
    }));
    const id = await start(request, await session(request));
    await events(request, id);
    const run = await snapshot(request, id);
    assert.equal(run.status, "failed");
    assert.equal(run.code, kind === "broken" ? "MODEL_STREAM_FAILED" : kind === "timeout" ? "MODEL_TIMEOUT" : "MODEL_AUTH_FAILED");
    assert.ok(!JSON.stringify(run).includes("private test body"));
  });
}
