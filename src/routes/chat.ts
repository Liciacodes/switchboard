import express, { type Request, type Response } from "express";
import type { Config } from "../config/env.js";
import { badRequest, rateLimited } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { requireApiKey } from "../middleware/auth.js";
import { ChatRequestSchema, type ChatCompletion, type ChatRequest } from "../providers/types.js";
import { cacheKey, type ResponseCache } from "../services/cache.js";
import { limitsFor, rateLimitHeaders, type RateLimiter } from "../services/rateLimiter.js";
import type { Attempt, Router } from "../services/router.js";
import type { KeyStore } from "../stores/keyStore.js";
import type { UsageEntry, UsageStore } from "../stores/usageStore.js";

/**
 * POST /v1/chat/completions: the one endpoint your apps call.
 *
 * In order: check the API key -> check the body -> rate limit -> cache
 * lookup -> providers with fallback -> cache the answer -> reply.
 * Every provider attempt and every cache hit is written to the usage log.
 */

export interface ChatRouteDeps {
  config: Config;
  keyStore: KeyStore;
  usageStore: UsageStore;
  rateLimiter: RateLimiter;
  cache: ResponseCache;
  router: Router;
}

/** What we keep in the cache for each answer. */
interface CachedCompletion {
  completion: ChatCompletion;
  provider: string;
}

export function chatRoutes(deps: ChatRouteDeps): express.Router {
  const routes = express.Router();
  routes.post("/v1/chat/completions", requireApiKey(deps.keyStore), (req, res) => handleChat(deps, req, res));
  return routes;
}

async function handleChat(deps: ChatRouteDeps, req: Request, res: Response): Promise<void> {
  const started = performance.now();
  const key = res.locals.apiKey;
  const requestId = res.locals.requestId;

  // 1. Check the body.
  const request = parseRequest(req.body);

  // 2. Rate limit. null = Redis is down: allowed through (fail open), already logged as an error.
  const decision = await deps.rateLimiter.check(key.id, limitsFor(key, deps.config.rateLimit));
  if (decision) {
    res.set(rateLimitHeaders(decision));
    if (!decision.allowed) {
      throw rateLimited(
        `Rate limit reached for this API key (per ${decision.blockedBy}). Try again in ${decision.retryAfterSeconds}s.`,
        decision.retryAfterSeconds,
      );
    }
  }

  const record = (entry: Omit<UsageEntry, "requestId" | "apiKeyId" | "requestedModel">) => {
    // Never let a usage-log failure break or slow the response.
    deps.usageStore
      .record({ requestId, apiKeyId: key.id, requestedModel: request.model, ...entry })
      .catch((err: unknown) => logger.error("could not write usage log", { requestId, err }));
  };

  // 3. Cache lookup. "Cache-Control: no-cache" skips it (and stores the fresh answer).
  const { stream: _stream, ...cacheable } = request;
  const entryKey = cacheKey({ apiKeyId: key.id, request: cacheable });
  const skipCache = /\bno-(cache|store)\b/i.test(req.get("cache-control") ?? "");

  if (!skipCache) {
    const hit = await deps.cache.get<CachedCompletion>(entryKey);
    if (hit) {
      record({
        provider: null,
        model: request.model,
        latencyMs: performance.now() - started,
        promptTokens: null,
        completionTokens: null,
        cacheHit: true,
        status: "success",
        httpStatus: 200,
        error: null,
      });
      res.set({ "X-Cache": "HIT", "X-Switchboard-Provider": hit.provider });
      res.json(hit.completion);
      return;
    }
  }
  res.set("X-Cache", "MISS");

  // 4. Providers, with fallback. Each attempt is logged as it happens.
  const result = await deps.router.complete(request, (attempt: Attempt) =>
    record({
      provider: attempt.provider,
      model: attempt.model,
      latencyMs: attempt.latencyMs,
      promptTokens: attempt.promptTokens,
      completionTokens: attempt.completionTokens,
      cacheHit: false,
      status: attempt.ok ? "success" : "error",
      httpStatus: attempt.httpStatus,
      error: attempt.error,
    }),
  );

  // 5. Store the answer (in the background; a failed write is only logged) and reply.
  void deps.cache.set(entryKey, { completion: result.completion, provider: result.provider } satisfies CachedCompletion);
  res.set("X-Switchboard-Provider", result.provider);
  res.json(result.completion);
}

function parseRequest(body: unknown): ChatRequest {
  if (body === undefined || body === null || typeof body !== "object") {
    throw badRequest("The request body must be a JSON object, sent with Content-Type: application/json.");
  }
  const parsed = ChatRequestSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const param = issue && issue.path.length > 0 ? issue.path.join(".") : null;
    throw badRequest(param ? `Invalid "${param}": ${issue?.message}` : `Invalid request: ${issue?.message}`, param);
  }
  if (parsed.data.stream === true) {
    throw badRequest("Streaming is not supported yet. Leave out \"stream\" or set it to false.", "stream");
  }
  return parsed.data;
}
