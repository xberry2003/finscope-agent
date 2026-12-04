import { normalizeContext } from "@earendil-works/pi-ai/utils/transcript";
import { getModelConfig } from "../config.ts";
import { createMimoAdapter } from "../model.ts";

export async function* streamModelText(prompt: string) {
  const adapter = createMimoAdapter();
  const stream = await adapter.streamFn(adapter.model, normalizeContext({
    messages: [{ role: "user", content: prompt, timestamp: Date.now() }],
  }));
  for await (const event of stream) {
    if (event.type === "text_delta") yield event.delta;
    if (event.type === "error") throw new Error(adapter.snapshot().code);
  }
}

if (import.meta.main) {
  try {
    const { model, baseUrl, apiKey } = getModelConfig();
    console.log(`MiMo model: ${model} at ${baseUrl}`);
    const chunks = [];
    for await (const delta of streamModelText("Reply with only these words: FinScope MiMo OK")) {
      chunks.push(delta);
    }
    const text = chunks.join("").trim();
    if (!text) throw new Error("MiMo returned no streamed text");
    console.log(`Stream text chunks: ${chunks.length}`);
    console.log(`Reply: ${text.replaceAll(apiKey, "[redacted]")}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "MiMo model check failed");
    process.exitCode = 1;
  }
}
