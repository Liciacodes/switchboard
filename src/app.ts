import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import type { Config } from "./config/env.js";
import { modelAliases as defaultAliases, type ModelAliases } from "./config/models.js";
import type { Redis } from "./db/redis.js";
import { ApiError, notFound, toApiError } from "./lib/errors.js";
import { logger } from "./lib/logger.js";
import { requireAdminToken } from "./middleware/adminAuth.js";
import { providerFactories } from "./providers/registry.js";
import type { Provider } from "./providers/types.js";
import { adminRoutes } from "./routes/admin.js";
import { chatRoutes } from "./routes/chat.js";
import { healthRoutes } from "./routes/health.js";
import { ResponseCache } from "./services/cache.js";
import { RateLimiter } from "./services/rateLimiter.js";
import { Router } from "./services/router.js";
import type { KeyStore } from "./stores/keyStore.js";
import type { UsageStore } from "./stores/usageStore.js";

/**
 * Builds the Express app from its parts. Nothing here connects to anything:
 * server.ts passes in real Postgres/Redis/providers, and tests pass in
 * in-memory versions and fake providers.
 */

declare global {
  namespace Express {
    interface Locals {
      requestId: string;
    }
  }
}

export interface AppDeps {
  config: Config;
  keyStore: KeyStore;
  usageStore: UsageStore;
  redis: Redis;
  /** Configured providers, in PROVIDER_ORDER. */
  providers: Provider[];
  /** Health check for Postgres, e.g. () => prisma.$queryRaw`SELECT 1`. */
  checkDatabase: () => Promise<unknown>;
  aliases?: ModelAliases;
}

export function createApp(deps: AppDeps): express.Express {
  const app = express();
  app.disable("x-powered-by");
  // Behind a proxy (most hosts), trust its X-Forwarded-* headers for the client IP and protocol.
  app.set("trust proxy", deps.config.trustProxy);

  app.use(requestId);
  app.use(requestLog);
  app.use(express.json({ limit: "1mb" }));

  app.use(healthRoutes({ checkDatabase: deps.checkDatabase, redis: deps.redis }));
  app.use(
    "/admin",
    requireAdminToken(deps.config.adminToken),
    adminRoutes({ keyStore: deps.keyStore, usageStore: deps.usageStore, providers: providerStatus(deps) }),
  );
  app.use(
    chatRoutes({
      config: deps.config,
      keyStore: deps.keyStore,
      usageStore: deps.usageStore,
      rateLimiter: new RateLimiter(deps.redis),
      cache: new ResponseCache(deps.redis, deps.config.cache.ttlSeconds),
      router: new Router({
        providers: deps.providers,
        aliases: deps.aliases ?? defaultAliases,
        knownProviders: Object.keys(providerFactories),
        timeoutMs: deps.config.providers.timeoutMs,
      }),
    }),
  );

  app.use((req) => {
    throw notFound(`No route for ${req.method} ${req.path}.`);
  });
  app.use(errorHandler);
  return app;
}

/** Every known provider, PROVIDER_ORDER first, and whether it is configured (has an API key). */
function providerStatus(deps: AppDeps): { name: string; configured: boolean }[] {
  const names = [...new Set([...deps.config.providers.order, ...Object.keys(providerFactories)])];
  return names.map((name) => ({ name, configured: deps.providers.some((p) => p.name === name) }));
}

/** Gives every request an id (or keeps a sensible one the caller sent) and returns it as X-Request-Id. */
const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get("x-request-id");
  res.locals.requestId = incoming && /^[\w.-]{1,128}$/.test(incoming) ? incoming : randomUUID();
  res.set("X-Request-Id", res.locals.requestId);
  next();
};

/** One log line per request, written when the response finishes. */
const requestLog: RequestHandler = (req, res, next) => {
  const started = performance.now();
  res.on("finish", () => {
    logger.info("request", {
      requestId: res.locals.requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      ms: Math.round(performance.now() - started),
      keyId: res.locals.apiKey?.id,
      cache: res.get("X-Cache"),
      provider: res.get("X-Switchboard-Provider"),
    });
  });
  next();
};

/** Turns every error into an OpenAI-style JSON error. Unexpected ones are logged and shown as a plain 500. */
const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const apiError = fromBodyParserError(err) ?? toApiError(err);
  if (!(err instanceof ApiError) && apiError.status >= 500) {
    logger.error("unexpected error", { requestId: res.locals.requestId, err });
  }
  res.status(apiError.status).set(apiError.headers).json(apiError.toBody());
};

/** express.json() reports bad bodies with its own error shape; translate those. */
function fromBodyParserError(err: unknown): ApiError | null {
  const type = (err as { type?: unknown } | null)?.type;
  if (type === "entity.parse.failed") return new ApiError(400, "The request body is not valid JSON.", "invalid_request_error");
  if (type === "entity.too.large") return new ApiError(413, "The request body is too large (max 1 MB).", "invalid_request_error");
  return null;
}
