import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

const envFile = fileURLToPath(new URL("../.env", import.meta.url));
try {
  loadEnvFile(envFile);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

function positiveInteger(name, fallback, max) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(`Invalid value for ${name}`);
  }
  return value;
}

function binding(prefix, port) {
  const host = process.env[`${prefix}_HOST`] ?? "127.0.0.1";
  if (host !== "127.0.0.1") throw new Error(`${prefix}_HOST must be 127.0.0.1`);
  return { host, port: positiveInteger(`${prefix}_PORT`, port, 65535) };
}

export const bindings = {
  web: binding("WEB", 5173),
  agent: binding("AGENT", 3001),
  finance: binding("FINANCE", 8000),
};

export function financialConnection() {
  const base = new URL(process.env.FINANCE_API_BASE_URL ?? origin(bindings.finance));
  if (base.protocol !== "http:" || base.hostname !== "127.0.0.1" ||
      base.pathname !== "/" || base.username || base.password || base.search || base.hash) {
    throw new Error("FINANCE_API_BASE_URL must be a loopback HTTP origin");
  }
  return { baseUrl: base.origin, timeoutMs: positiveInteger("FINANCE_API_TIMEOUT_MS", 5000, 60000) };
}

export function origin({ host, port }) {
  return `http://${host}:${port}`;
}

if (process.argv[2] === "--bindings") {
  financialConnection();
  console.log(JSON.stringify(bindings));
}
