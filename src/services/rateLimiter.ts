import type { Redis } from "../db/redis.js";
import { logger } from "../lib/logger.js";
import type { ApiKeyRecord } from "../stores/keyStore.js";

/**
 * Per-key rate limits in Redis: N requests per minute and M per day.
 *
 * It uses "fixed windows": a counter per key per clock minute
 * (rl:<keyId>:m:<minute number>) and per UTC day (rl:<keyId>:d:<day number>).
 * Each request adds 1 to both. Each counter expires once its window is over,
 * so Redis cleans up after itself.
 *
 * A rejected request is taken back off both counters, so hammering while
 * blocked does not use up the day's allowance.
 */

export interface Limits {
  perMinute: number;
  perDay: number;
}

export interface WindowState {
  limit: number;
  remaining: number;
  /** Seconds until this window starts over. */
  resetSeconds: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  /** Which limit stopped the request (the day wins if both are used up), or null when allowed. */
  blockedBy: "minute" | "day" | null;
  /** When blocked: seconds to wait before trying again (the Retry-After value). */
  retryAfterSeconds: number;
  minute: WindowState;
  day: WindowState;
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** A key's own limits if it has them, otherwise the defaults from config. */
export function limitsFor(key: Pick<ApiKeyRecord, "rpmLimit" | "rpdLimit">, defaults: Limits): Limits {
  return { perMinute: key.rpmLimit ?? defaults.perMinute, perDay: key.rpdLimit ?? defaults.perDay };
}

export class RateLimiter {
  constructor(
    private readonly redis: Redis,
    /** The clock, replaceable in tests. */
    private readonly now: () => number = Date.now,
  ) {}

  async check(keyId: string, limits: Limits): Promise<RateLimitDecision | null> {
    const now = this.now();
    const minuteKey = `rl:${keyId}:m:${Math.floor(now / MINUTE_MS)}`;
    const dayKey = `rl:${keyId}:d:${Math.floor(now / DAY_MS)}`;
    const minuteReset = secondsUntilNext(now, MINUTE_MS);
    const dayReset = secondsUntilNext(now, DAY_MS);

    let minuteCount: number;
    let dayCount: number;
    try {
      // MULTI/EXEC runs these four commands together, in order.
      const results = await this.redis
        .multi()
        .incr(minuteKey)
        .expire(minuteKey, 60)
        .incr(dayKey)
        .expire(dayKey, 86_400)
        .exec();
      minuteCount = Number(results?.[0]?.[1]);
      dayCount = Number(results?.[2]?.[1]);
      if (!Number.isFinite(minuteCount) || !Number.isFinite(dayCount)) throw new Error("unexpected MULTI result");

      const overDay = dayCount > limits.perDay;
      const overMinute = minuteCount > limits.perMinute;
      const allowed = !overDay && !overMinute;
      if (!allowed) {
        await this.redis.multi().decr(minuteKey).decr(dayKey).exec();
        minuteCount -= 1;
        dayCount -= 1;
      }

      return {
        allowed,
        blockedBy: allowed ? null : overDay ? "day" : "minute",
        // If the day is used up, waiting for the next minute would not help.
        retryAfterSeconds: allowed ? 0 : overDay ? dayReset : minuteReset,
        minute: { limit: limits.perMinute, remaining: Math.max(0, limits.perMinute - minuteCount), resetSeconds: minuteReset },
        day: { limit: limits.perDay, remaining: Math.max(0, limits.perDay - dayCount), resetSeconds: dayReset },
      };
    } catch (err) {
      // Redis is down. Returning null tells the caller "no decision"; the request goes on (fail open).
      logger.error("rate limiter unavailable, allowing request", { keyId, err });
      return null;
    }
  }
}

/** Headers that tell the caller where they stand, sent on every response. */
export function rateLimitHeaders(decision: RateLimitDecision): Record<string, string> {
  return {
    "X-RateLimit-Limit-Minute": String(decision.minute.limit),
    "X-RateLimit-Remaining-Minute": String(decision.minute.remaining),
    "X-RateLimit-Reset-Minute": String(decision.minute.resetSeconds),
    "X-RateLimit-Limit-Day": String(decision.day.limit),
    "X-RateLimit-Remaining-Day": String(decision.day.remaining),
    "X-RateLimit-Reset-Day": String(decision.day.resetSeconds),
  };
}

function secondsUntilNext(now: number, windowMs: number): number {
  return Math.max(1, Math.ceil((windowMs - (now % windowMs)) / 1000));
}
