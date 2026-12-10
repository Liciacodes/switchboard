import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { normalizePem } from "../src/db/prisma.js";
import { logger } from "../src/lib/logger.js";

/**
 * Start command for hosts with no separate "release" step (Render's free
 * plan has no pre-deploy command): apply database migrations, then start the
 * API in this same process. If migrations fail, the API doesn't start, so
 * the host keeps the previous version running.
 *
 *   node dist/scripts/deploy-start.js
 *
 * With DATABASE_CA_CERT set, the migration connection checks the database's
 * certificate against that CA too, like the API itself does.
 */

/** TLS settings Prisma's migration engine reads from the URL. */
const TLS_URL_PARAMS = ["sslmode", "sslrootcert", "sslcert", "sslkey", "sslaccept", "uselibpqcompat"];

/**
 * The URL for `prisma migrate deploy`. With a CA file: TLS required, the
 * certificate must be signed by that CA (Prisma calls the CA file `sslcert`),
 * and invalid certificates are refused (`sslaccept=strict`).
 */
export function migrationUrl(databaseUrl: string, caFile: string | undefined): string {
  if (!caFile) return databaseUrl;
  const url = new URL(databaseUrl);
  for (const name of TLS_URL_PARAMS) url.searchParams.delete(name);
  url.searchParams.set("sslmode", "require");
  url.searchParams.set("sslcert", caFile);
  url.searchParams.set("sslaccept", "strict");
  return url.toString();
}

function migrate(): boolean {
  const databaseUrl = process.env["DATABASE_URL"];
  if (!databaseUrl) {
    logger.error("startup failed: DATABASE_URL is not set");
    return false;
  }

  const ca = normalizePem(process.env["DATABASE_CA_CERT"] ?? "");
  let caFile: string | undefined;
  if (ca) {
    caFile = join(tmpdir(), "database-ca.crt");
    writeFileSync(caFile, ca);
  }

  logger.info("applying database migrations", { verifyCa: Boolean(caFile) });
  // The Prisma CLI's own entry file, run with this Node (no shell, works on any OS).
  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  const result = spawnSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: migrationUrl(databaseUrl, caFile) },
  });
  if (result.status !== 0) {
    logger.error("startup failed: database migrations did not apply", { exitCode: result.status, signal: result.signal });
    return false;
  }
  return true;
}

// Run only when executed directly (not when a test imports this file).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (migrate()) await import("../src/server.js");
  else process.exitCode = 1;
}
