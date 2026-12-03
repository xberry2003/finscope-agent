type Status = "ok" | "error" | "unknown";
type FinancialHealth = {
  fastapi: "ok" | "error";
  sqlite: Status;
  code?: "SQLITE_UNAVAILABLE" | "UPSTREAM_UNAVAILABLE" | "UPSTREAM_TIMEOUT" | "INVALID_RESPONSE";
};

const invalid: FinancialHealth = { fastapi: "error", sqlite: "unknown", code: "INVALID_RESPONSE" };

export async function getFinancialHealth(baseUrl: string, timeoutMs: number): Promise<FinancialHealth> {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(new URL("/health", baseUrl), {
      signal,
      redirect: "manual",
      headers: { accept: "application/json" },
    });
    if (![200, 503].includes(response.status) ||
        response.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
      await response.body?.cancel();
      return invalid;
    }

    const decoder = new TextDecoder();
    let json = "";
    let bytes = 0;
    if (!response.body) return invalid;
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > 8192) return invalid;
      json += decoder.decode(chunk, { stream: true });
    }
    json += decoder.decode();
    const body: unknown = JSON.parse(json);
    if (typeof body !== "object" || body === null ||
        !("service" in body) || body.service !== "financial-data" ||
        !("status" in body) || !("sqlite" in body)) return invalid;
    if (response.status === 200 && body.status === "ok" && body.sqlite === "ok") {
      return { fastapi: "ok", sqlite: "ok" };
    }
    if (response.status === 503 && body.status === "degraded" && body.sqlite === "error") {
      return { fastapi: "ok", sqlite: "error", code: "SQLITE_UNAVAILABLE" };
    }
    return invalid;
  } catch (error) {
    if (error instanceof SyntaxError) return invalid;
    return {
      fastapi: "error",
      sqlite: "unknown",
      code: signal.aborted ? "UPSTREAM_TIMEOUT" : "UPSTREAM_UNAVAILABLE",
    };
  }
}
