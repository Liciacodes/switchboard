import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { createPrisma } from "./db/prisma.js";
import { createRedis } from "./db/redis.js";
import { logger } from "./lib/logger.js";
import { buildProviders } from "./providers/registry.js";
import { PrismaKeyStore } from "./stores/keyStore.js";
import { PrismaUsageStore } from "./stores/usageStore.js";

/**
 * The real entry point: reads settings, connects to Postgres and Redis,
 * builds the providers, starts the HTTP server, and shuts down cleanly on
 * SIGTERM (what Docker and hosting platforms send) or Ctrl+C.
 */

function main(): void {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    logger.error("startup failed: invalid configuration", { error: err instanceof Error ? err.message : String(err) });
    process.exit(1);
  }

  const providers = buildProviders(config.providers);
  if (providers.length === 0) {
    logger.warn("no providers configured: every chat request will fail until a provider API key is set");
  }

  const prisma = createPrisma(config.databaseUrl, config.databaseCaCert);
  const redis = createRedis(config.redisUrl);

  const app = createApp({
    config,
    keyStore: new PrismaKeyStore(prisma),
    usageStore: new PrismaUsageStore(prisma),
    redis,
    providers,
    checkDatabase: () => prisma.$queryRaw`SELECT 1`,
  });

  const server = app.listen(config.port, () => {
    logger.info("switchboard listening", { port: config.port, providers: providers.map((p) => p.name) });
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("shutting down", { signal });

    // If something hangs, don't wait forever.
    setTimeout(() => {
      logger.error("shutdown took too long, forcing exit");
      process.exit(1);
    }, 10_000).unref();

    // Stop taking new requests, let in-flight ones finish, then close connections.
    server.close(async () => {
      await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
      logger.info("shutdown complete");
      process.exit(0);
    });
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main();
