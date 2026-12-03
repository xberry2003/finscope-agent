import { bindings, financialConnection } from "../../../scripts/dev-config.mjs";

export const config = {
  ...bindings.agent,
  ...financialConnection(),
  environment: process.env.APP_ENV === "development" || !process.env.APP_ENV
    ? "development"
    : process.env.APP_ENV === "test" ? "test" : "custom",
};
