type ServiceState = "ok" | "error" | "unknown";
export type PiPackage = { version: string | null; loaded: boolean; ready: boolean };

export type SystemStatus = {
  node: "ok";
  phase: "STEP 01";
  environment: string;
  pi: { ready: boolean; core: PiPackage; ai: PiPackage };
  financial: { fastapi: ServiceState; sqlite: ServiceState; code?: string };
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isPiPackage(value: unknown): value is PiPackage {
  return isRecord(value) && (typeof value.version === "string" || value.version === null) &&
    typeof value.loaded === "boolean" && typeof value.ready === "boolean";
}

function isServiceState(value: unknown): value is ServiceState {
  return value === "ok" || value === "error" || value === "unknown";
}

function isSystemStatus(value: unknown): value is SystemStatus {
  return isRecord(value) && value.node === "ok" && value.phase === "STEP 01" &&
    typeof value.environment === "string" && isRecord(value.pi) &&
    typeof value.pi.ready === "boolean" && isPiPackage(value.pi.core) && isPiPackage(value.pi.ai) &&
    isRecord(value.financial) && isServiceState(value.financial.fastapi) &&
    isServiceState(value.financial.sqlite) &&
    (value.financial.code === undefined || typeof value.financial.code === "string");
}

export async function getSystemStatus(signal: AbortSignal) {
  const response = await fetch("/api/system/status", {
    signal: AbortSignal.any([signal, AbortSignal.timeout(65000)]),
    cache: "no-store",
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error("Agent status request failed");
  const body: unknown = await response.json();
  if (!isSystemStatus(body)) throw new Error("Invalid agent status");
  return body;
}
