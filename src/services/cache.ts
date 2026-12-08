import type { Redis } from "../db/redis.js";
import { logger } from "../lib/logger.js";
import { stableHash } from "../lib/stableHash.js";

/**
 * Response cache in Redis.
 *
 * The cache key is a SHA-256 of: the caller's API key id + the whole request
 * (model, messages and every parameter). So:
 *  - the same app sending the exact same request gets the stored answer;
 *  - a different app never gets another app's answer, even for the same request;
 *  - changing any parameter (e.g. temperature) is a different entry.
 *
 * Entries expire after the TTL. If Redis fails, the cache steps aside: a
 * read counts as a miss and a failed write is only logged.
 */

export interface CacheKeyInput {
  apiKeyId: string;
  /** The full chat request body: model, messages and all parameters. */
  request: Record<string, unknown>;
}

// Bump "v1" if the stored format ever changes, so old entries are ignored.
export function cacheKey({ apiKeyId, request }: CacheKeyInput): string {
  return `cache:v1:${stableHash({ apiKeyId, request })}`;
}

export class ResponseCache {
  constructor(
    private readonly redis: Redis,
    private readonly ttlSeconds: number,
  ) {}

  async get<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.redis.get(key);
      return raw === null ? null : (JSON.parse(raw) as T);
    } catch (err) {
      logger.error("cache read failed, treating as a miss", { err });
      return null;
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    try {
      await this.redis.set(key, JSON.stringify(value), "EX", this.ttlSeconds);
    } catch (err) {
      logger.error("cache write failed, response not cached", { err });
    }
  }
}
