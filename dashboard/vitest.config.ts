import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Unit tests for the dashboard's pure helpers in lib/ (no browser, no Switchboard).
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
