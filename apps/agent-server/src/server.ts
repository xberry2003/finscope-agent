import { createServer } from "node:http";
import { config } from "./config.ts";
import { inspectPiRuntime } from "./runtime.ts";
import { getFinancialHealth } from "./clients/financial-client.ts";
import { createPocApi, type PocOptions } from "./poc-api.ts";

export async function createAgentServer(settings = config, pocOptions?: PocOptions) {
  const pi = await inspectPiRuntime();
  const poc = createPocApi(settings, pocOptions);
  const local = { service: "agent-server", node: "ok", phase: "STEP 01", pi, environment: settings.environment };
  return createServer(async (request, response) => {
    const reply = (status: number, body: object) => {
      response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      response.end(JSON.stringify(body));
    };
    const path = request.url?.split("?")[0];
    try {
      if (path && await poc(request, response, path)) return;
    } catch {
      if (!response.headersSent && !response.destroyed) reply(500, { code: "INTERNAL_ERROR" });
      else response.destroy();
      return;
    }
    if (request.method !== "GET") return reply(405, { code: "METHOD_NOT_ALLOWED" });
    if (path === "/api/health") return reply(pi.ready ? 200 : 503, local);
    if (path !== "/api/system/status") return reply(404, { code: "NOT_FOUND" });
    try {
      const financial = await getFinancialHealth(settings.baseUrl, settings.timeoutMs);
      return reply(200, { ...local, financial });
    } catch {
      return reply(500, { code: "INTERNAL_ERROR" });
    }
  });
}

if (import.meta.main) {
  const server = await createAgentServer();
  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error("Agent Server listen failed:", error.code ?? error.name);
    process.exitCode = 1;
  });
  server.listen(config.port, config.host, () => {
    console.log(`Agent Server listening on http://${config.host}:${config.port}`);
  });
  const shutdown = () => {
    const deadline = setTimeout(() => server.closeAllConnections(), 7000);
    deadline.unref();
    server.close(() => clearTimeout(deadline));
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
