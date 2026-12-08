import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// The Prisma CLI (generate, migrate) reads its settings from this file.
// Load .env if there is one, using Node's built-in loader. It never overrides
// variables that are already set, so CI and Docker values win.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Only migrate commands need this. `prisma generate` works without it.
    url: process.env["DATABASE_URL"],
  },
});
