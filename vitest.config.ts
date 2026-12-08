import { defineConfig } from "vitest/config";

// Two groups of tests:
// - unit: fast, no Postgres/Redis/network needed. Runs anywhere with `npm test`.
// - integration: talks to a real Postgres and Redis. Runs in CI, or locally with
//   `docker compose up postgres redis` then `npm run test:integration`.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/integration/**"],
          environment: "node",
        },
      },
      {
        test: {
          name: "integration",
          include: ["tests/integration/**/*.test.ts"],
          environment: "node",
          // Integration tests share one database, so run files one at a time.
          fileParallelism: false,
        },
      },
    ],
  },
});
