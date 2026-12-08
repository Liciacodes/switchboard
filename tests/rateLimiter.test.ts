import { beforeEach, describe, expect, it } from "vitest";
import type { Redis } from "../src/db/redis.js";
import { limitsFor, RateLimiter, rateLimitHeaders } from "../src/services/rateLimiter.js";
import { makeBrokenRedis, makeMockRedis } from "./helpers/redis.js";

// A controllable clock: 2026-12-08 10:00:15 UTC, i.e. 15 seconds into a minute.
const START = Date.UTC(2026, 11, 8, 10, 0, 15);

describe("RateLimiter", () => {
  let redis: Redis;
  let now: number;
  let limiter: RateLimiter;

  beforeEach(async () => {
    redis = await makeMockRedis();
    now = START;
    limiter = new RateLimiter(redis, () => now);
  });

  const hit = (keyId = "key-a", limits = { perMinute: 3, perDay: 10 }) => limiter.check(keyId, limits);

  it("allows requests up to the per-minute limit and counts down", async () => {
    expect(await hit()).toMatchObject({ allowed: true, minute: { remaining: 2 }, day: { remaining: 9 } });
    expect(await hit()).toMatchObject({ allowed: true, minute: { remaining: 1 } });
    expect(await hit()).toMatchObject({ allowed: true, minute: { remaining: 0 } });
  });

  it("blocks the next request and says to retry when the minute ends", async () => {
    for (let i = 0; i < 3; i++) await hit();
    const blocked = await hit();
    expect(blocked).toMatchObject({ allowed: false, blockedBy: "minute", minute: { remaining: 0 } });
    expect(blocked?.retryAfterSeconds).toBe(45); // 15s into the minute -> 45s left
  });

  it("starts fresh in the next minute", async () => {
    for (let i = 0; i < 4; i++) await hit();
    now = START + 45_000; // 10:01:00
    expect(await hit()).toMatchObject({ allowed: true, minute: { remaining: 2 } });
  });

  it("blocks for the rest of the day once the daily limit is used", async () => {
    const limits = { perMinute: 100, perDay: 2 };
    await hit("key-a", limits);
    await hit("key-a", limits);
    const blocked = await hit("key-a", limits);
    expect(blocked).toMatchObject({ allowed: false, blockedBy: "day" });
    // 10:00:15 UTC -> 13h 59m 45s until midnight UTC
    expect(blocked?.retryAfterSeconds).toBe(13 * 3600 + 59 * 60 + 45);
  });

  it("does not use up the daily allowance with rejected requests", async () => {
    const limits = { perMinute: 1, perDay: 5 };
    await hit("key-a", limits); // allowed: day used = 1
    for (let i = 0; i < 10; i++) await hit("key-a", limits); // all blocked by the minute limit
    now = START + 60_000;
    expect(await hit("key-a", limits)).toMatchObject({ allowed: true, day: { remaining: 3 } });
  });

  it("counts each key separately", async () => {
    for (let i = 0; i < 4; i++) await hit("key-a");
    expect(await hit("key-b")).toMatchObject({ allowed: true, minute: { remaining: 2 } });
  });

  it("sets expiry on its counters so Redis cleans up", async () => {
    await hit();
    const minuteKey = `rl:key-a:m:${Math.floor(START / 60_000)}`;
    const ttl = await redis.ttl(minuteKey);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(60);
  });

  it("returns null (no decision) when Redis is down, so the request is not blocked", async () => {
    const broken = new RateLimiter(makeBrokenRedis(), () => now);
    expect(await broken.check("key-a", { perMinute: 1, perDay: 1 })).toBeNull();
  });
});

describe("limitsFor", () => {
  const defaults = { perMinute: 60, perDay: 5_000 };

  it("uses the key's own limits when set", () => {
    expect(limitsFor({ rpmLimit: 10, rpdLimit: 100 }, defaults)).toEqual({ perMinute: 10, perDay: 100 });
  });

  it("falls back to the defaults for limits the key does not set", () => {
    expect(limitsFor({ rpmLimit: null, rpdLimit: 100 }, defaults)).toEqual({ perMinute: 60, perDay: 100 });
  });
});

describe("rateLimitHeaders", () => {
  it("describes both windows", () => {
    const headers = rateLimitHeaders({
      allowed: true,
      blockedBy: null,
      retryAfterSeconds: 0,
      minute: { limit: 60, remaining: 59, resetSeconds: 45 },
      day: { limit: 5000, remaining: 4999, resetSeconds: 50_385 },
    });
    expect(headers).toEqual({
      "X-RateLimit-Limit-Minute": "60",
      "X-RateLimit-Remaining-Minute": "59",
      "X-RateLimit-Reset-Minute": "45",
      "X-RateLimit-Limit-Day": "5000",
      "X-RateLimit-Remaining-Day": "4999",
      "X-RateLimit-Reset-Day": "50385",
    });
  });
});
