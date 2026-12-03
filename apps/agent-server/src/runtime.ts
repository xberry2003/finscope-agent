import { readFile } from "node:fs/promises";
const expectedVersion = "1.3.0";

async function inspectPi(name: string, load: () => Promise<object>, entry: string) {
  let version: string | null = null;
  try {
    const manifestUrl = new URL("../package.json", import.meta.resolve(name));
    const manifest = JSON.parse(await readFile(manifestUrl, "utf8")) as { version: string };
    version = manifest.version;
    const loaded = typeof Reflect.get(await load(), entry) === "function";
    return { version, loaded, ready: loaded && version === expectedVersion };
  } catch {
    return { version, loaded: false, ready: false };
  }
}

export async function inspectPiRuntime() {
  const [core, ai] = await Promise.all([
    inspectPi("@earendil-works/pi-agent-core", () => import("@earendil-works/pi-agent-core"), "Agent"),
    inspectPi("@earendil-works/pi-ai", () => import("@earendil-works/pi-ai"), "createModels"),
  ]);
  return { ready: core.ready && ai.ready, core, ai, model: "unverified", agentPoc: "pending" };
}
