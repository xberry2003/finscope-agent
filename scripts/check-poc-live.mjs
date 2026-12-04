import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const alternate = process.argv.includes("--alternate");
const origin = "http://127.0.0.1:5173";
let cookie;
let remaining = alternate ? 1 : 5;

async function request(path, method = "GET", data) {
  const response = await fetch(origin + path, {
    method, signal: AbortSignal.timeout(105_000), redirect: "error",
    headers: { ...(cookie ? { cookie } : {}), ...(data ? { "content-type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  assert.equal(response.ok, true, `${method} ${path} HTTP ${response.status}`);
  cookie ??= response.headers.get("set-cookie")?.split(";")[0];
  return response;
}

const session = async () => (await (await request("/api/sessions", "POST")).json()).sessionId;

async function run(label, sessionId, prompt) {
  assert.ok(remaining-- > 0, "live test run budget exhausted");
  const { runId } = await (await request(`/api/sessions/${sessionId}/runs`, "POST", { prompt, requestId: randomUUID() })).json();
  const response = await request(`/api/runs/${runId}/events`);
  assert.match(response.headers.get("content-type"), /^text\/event-stream/);
  let body = "";
  let eventBeforeTerminal = false;
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    body += chunk;
    if (!body.includes("event: run_finished") && /event: (?:text_delta|tool_finished)/.test(body)) eventBeforeTerminal = true;
  }
  const events = body.split("\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
  const terminal = events.filter(event => event.type === "run_finished");
  assert.equal(terminal.length, 1);
  const result = await (await request(`/api/runs/${runId}`)).json();
  console.log(JSON.stringify({
    label, prompt, eventBeforeTerminal, status: result.status, code: result.code, text: result.text,
    toolTrace: result.tools, metrics: result.metrics,
  }));
  assert.equal(result.status, "completed");
  assert.ok(result.text);
  assert.ok(eventBeforeTerminal);
  assert.equal(result.metrics.modelCalls <= 4, true);
  return result;
}

const chainPrompt = "在2024年德国市场，查询收入依赖度最高的测试企业，再查询这家企业的企业详情及证据。";
function assertChain(result, id, ratio) {
  assert.deepEqual(result.tools.map(tool => tool.toolName), ["query_test_companies", "get_test_company_details"]);
  assert.equal(result.tools[0].result.data[0].company_id, id);
  assert.equal(result.tools[1].args.company_id, id);
  assert.deepEqual(result.tools[0].result.data[0], result.tools[1].result.data[0]);
  assert.equal(result.tools[1].result.data[0].revenue_ratio, ratio);
  assert.equal(result.metrics.modelCalls, 3);
}

if (alternate) {
  assertChain(await run("D: alternate fixture", await session(), chainPrompt), "MOCK-003", "40.00");
} else {
  const plain = await run("A: plain text", await session(), "只回复：FinScope MiMo OK。无需调用工具。");
  assert.equal(plain.tools.length, 0);
  assert.match(plain.text, /FinScope MiMo OK/);
  const ranking = await run("B: rank only", await session(), "按当地收入金额查询2024年德国市场虚构测试企业前三名，只要排名。");
  assert.deepEqual(ranking.tools.map(tool => tool.toolName), ["query_test_companies"]);
  assert.deepEqual(ranking.tools[0].result.data.map(row => row.company_id), ["MOCK-002", "MOCK-001", "MOCK-003"]);
  const chainSession = await session();
  assertChain(await run("C: rank then details", chainSession, chainPrompt), "MOCK-001", "25.00");
  const empty = await run("E: no data", await session(), "查询2024年 ZZ 市场的虚构企业收入金额排名。");
  assert.equal(empty.tools[0].result.status, "no_data");
  const followUp = await run("F: follow-up", chainSession, "把刚才排名第一的企业的 ID 和收入依赖度再告诉我。");
  assert.match(followUp.text, /MOCK-001/);
  assert.match(followUp.text, /25(?:\.00)?\s*%/);
}
