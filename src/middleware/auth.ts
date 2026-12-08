import type { RequestHandler } from "express";
import { hashApiKey, looksLikeApiKey } from "../lib/apiKeys.js";
import { unauthorized } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import type { ApiKeyRecord, KeyStore } from "../stores/keyStore.js";

// Tell TypeScript that, after this middleware, `res.locals.apiKey` holds the caller's key.
declare global {
  namespace Express {
    interface Locals {
      apiKey: ApiKeyRecord;
    }
  }
}

/**
 * Checks the caller's API key before any route that needs one.
 *
 *   Authorization: Bearer sb_...
 *
 * Missing, badly formed, unknown or revoked keys get a 401 in the OpenAI
 * error format. A good key is put on `res.locals.apiKey` for later steps
 * (rate limiting, caching, usage logging).
 */
export function requireApiKey(keyStore: KeyStore): RequestHandler {
  return async (req, res, next) => {
    const match = req.get("authorization")?.match(/^Bearer\s+(\S+)\s*$/i);
    if (!match?.[1]) {
      throw unauthorized("Missing API key. Send it as the header: Authorization: Bearer sb_...");
    }

    const token = match[1];
    if (!looksLikeApiKey(token)) throw unauthorized();

    const key = await keyStore.findByHash(hashApiKey(token));
    if (!key) throw unauthorized();
    if (key.revokedAt) throw unauthorized("This API key has been revoked.");

    res.locals.apiKey = key;

    // Recording "last used" must never slow down or break the request.
    keyStore.touch(key.id).catch((err: unknown) => logger.warn("could not update key lastUsedAt", { keyId: key.id, err }));

    next();
  };
}
