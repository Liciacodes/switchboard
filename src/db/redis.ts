import { Redis } from "ioredis";
import { logger } from "../lib/logger.js";

/**
 * Creates the Redis client. One per process, shared by the rate limiter,
 * the cache and the health check.
 *
 * If Redis goes away, ioredis keeps reconnecting in the background. A
 * command waits through at most 2 reconnect attempts, then fails, so a
 * Redis outage gives quick errors instead of hanging requests.
 */
export function createRedis(url: string): Redis {
  const redis = new Redis(url, { maxRetriesPerRequest: 2, connectTimeout: 5_000 });
  // Without a listener, a connection error would crash the process.
  redis.on("error", (err: Error) => logger.error("redis connection error", { err: err.message }));
  return redis;
}

export type { Redis };
