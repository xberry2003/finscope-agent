import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createAgentServer } from "../src/server.ts";

async function start(context: TestContext, server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => {
    server.closeAllConnections();
    if (server.listening) return new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function agent(context: TestContext, baseUrl: string, timeoutMs = 1000) {
  return start(context, await createAgentServer({
    host: "127.0.0.1", port: 0, baseUrl, timeoutMs, environment: "test",
  }));
}

async function aggregate(context: TestContext, listener: RequestListener, timeoutMs?: number) {
  const upstream = await start(context, createServer(listener));
  const origin = await agent(context, upstream, timeoutMs);
  const response = await fetch(origin + "/api/system/status");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.node, "ok");
  assert.equal(body.phase, "STEP 01");
  return body.financial;
}

test("Node health verifies real Pi imports and installed versions", async (context) => {
  const origin = await agent(context, "http://127.0.0.1:1");
  const response = await fetch(origin + "/api/health");
  assert.equal(response.status, 200);
  const { node, pi } = await response.json();
  assert.equal(node, "ok");
  assert.equal(pi.ready, true);
  assert.deepEqual(pi.core, { version: "1.3.0", loaded: true, ready: true });
  assert.deepEqual(pi.ai, { version: "1.3.0", loaded: true, ready: true });
  assert.equal(pi.model, "unverified");
  assert.equal(pi.agentPoc, "pending");
});

test("HTTP client reports healthy FastAPI and SQLite", async (context) => {
  const financial = await aggregate(context, (request, response) => {
    assert.equal(request.url, "/health");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ service: "financial-data", status: "ok", sqlite: "ok" }));
  });
  assert.deepEqual(financial, { fastapi: "ok", sqlite: "ok" });
});

test("SQLite failure preserves the reachable FastAPI state", async (context) => {
  const financial = await aggregate(context, (_, response) => {
    response.writeHead(503, { "content-type": "application/json" });
    response.end(JSON.stringify({ service: "financial-data", status: "degraded", sqlite: "error" }));
  });
  assert.deepEqual(financial, { fastapi: "ok", sqlite: "error", code: "SQLITE_UNAVAILABLE" });
});

test("Node remains reachable when FastAPI is down", async (context) => {
  const upstream = createServer();
  const address = await start(context, upstream);
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
  const origin = await agent(context, address);
  const response = await fetch(origin + "/api/system/status");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.node, "ok");
  assert.deepEqual(body.financial, { fastapi: "error", sqlite: "unknown", code: "UPSTREAM_UNAVAILABLE" });
});

test("HTTP timeout covers a response that stalls after headers", async (context) => {
  const financial = await aggregate(context, (_, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.write("{");
  }, 200);
  assert.deepEqual(financial, { fastapi: "error", sqlite: "unknown", code: "UPSTREAM_TIMEOUT" });
});

for (const [name, status, contentType, body] of [
  ["non-JSON", 200, "text/html", "<h1>Unavailable</h1>"],
  ["malformed JSON", 200, "application/json", "{"],
  ["invalid structure", 200, "application/json", '{"sqlite":"ok"}'],
  ["redirect", 302, "application/json", "{}"],
  ["oversized response", 200, "application/json", " ".repeat(8193)],
] as const) {
  test(`HTTP client rejects ${name}`, async (context) => {
    const financial = await aggregate(context, (_, response) => {
      response.writeHead(status, { "content-type": contentType, location: "/unexpected" });
      response.end(body);
    });
    assert.deepEqual(financial, { fastapi: "error", sqlite: "unknown", code: "INVALID_RESPONSE" });
  });
}
