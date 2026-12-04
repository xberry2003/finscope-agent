import type { StreamFn } from "@earendil-works/pi-agent-core";
import type { Api, Model } from "@earendil-works/pi-ai";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import { getModelConfig } from "./config.ts";

export type ModelAdapter = {
  model: Model<Api>;
  streamFn: StreamFn;
  snapshot: () => { code: string; usage: { input: number; output: number; total: number } | null };
};

export function createMimoAdapter(settings = getModelConfig(), timeoutMs = 30_000): ModelAdapter {
  const model: Model<"openai-completions"> = {
    id: settings.model, name: settings.model, api: "openai-completions",
    provider: settings.provider, baseUrl: settings.baseUrl,
    input: ["text"], reasoning: true, contextWindow: 1_048_576, maxTokens: 1024,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    compat: {
      // This Pi format emits the thinking.type field also used by MiMo.
      thinkingFormat: "deepseek", supportsDeveloperRole: false,
      supportsReasoningEffort: false, maxTokensField: "max_completion_tokens",
    },
  };
  let status: number | undefined;
  let timer: AbortSignal;
  let usage: ReturnType<ModelAdapter["snapshot"]>["usage"] = null;
  return {
    model,
    streamFn: (_, context, options) => {
      timer = AbortSignal.timeout(timeoutMs);
      status = undefined;
      usage = null;
      return streamSimple(model, context, {
        ...options,
        apiKey: settings.apiKey,
        signal: options?.signal ? AbortSignal.any([options.signal, timer]) : timer,
        maxRetries: 0,
        fetch: async (input, init) => {
          const response = await fetch(input, { ...init, redirect: "error" });
          status = response.status;
          return response;
        },
        onProviderStreamEvent: (chunk) => {
          if (!chunk || typeof chunk !== "object" || !("usage" in chunk) ||
              !chunk.usage || typeof chunk.usage !== "object") return;
          const { prompt_tokens, completion_tokens, total_tokens } = chunk.usage as Record<string, unknown>;
          const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
          if (count(prompt_tokens) && count(completion_tokens) && count(total_tokens)) {
            usage = { input: prompt_tokens, output: completion_tokens, total: total_tokens };
          }
        },
      });
    },
    snapshot: () => ({
      code: timer?.aborted ? "MODEL_TIMEOUT" : status === 401 || status === 403 ? "MODEL_AUTH_FAILED" :
        status === 429 ? "MODEL_RATE_LIMIT" : status === 200 ? "MODEL_STREAM_FAILED" : "MODEL_UNAVAILABLE",
      usage,
    }),
  };
}
