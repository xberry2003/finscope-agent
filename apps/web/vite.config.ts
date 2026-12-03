import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { bindings, origin } from "../../scripts/dev-config.mjs";

const proxy = { "/api": origin(bindings.agent) };

export default defineConfig({
  plugins: [react()],
  server: { ...bindings.web, strictPort: true, proxy },
  preview: { ...bindings.web, strictPort: true, proxy },
});
