import { bindings, financialConnection } from "../../../scripts/dev-config.mjs";

export const config = {
  ...bindings.agent,
  ...financialConnection(),
  environment: process.env.APP_ENV === "development" || !process.env.APP_ENV
    ? "development"
    : process.env.APP_ENV === "test" ? "test" : "custom",
};

export function getModelConfig() {
  const provider = process.env.LLM_PROVIDER?.trim();
  const baseUrl = process.env.LLM_BASE_URL?.trim().replace(/\/$/, "");
  const model = process.env.LLM_MODEL?.trim();
  const apiKey = process.env.LLM_API_KEY?.trim();
  if (provider !== "xiaomi-mimo" || baseUrl !== "https://api.xiaomimimo.com/v1") {
    throw new Error("Expected the official MiMo pay-as-you-go endpoint in LLM_BASE_URL");
  }
  if (!model || !/^mimo-[a-z0-9.-]+$/.test(model)) {
    throw new Error("Set LLM_MODEL to a MiMo model ID");
  }
  if (!apiKey) throw new Error("Set LLM_API_KEY in the local .env");
  return { provider, baseUrl, model, apiKey };
}
