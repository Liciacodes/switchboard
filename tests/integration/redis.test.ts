import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRedis, type Redis } from "../../src/db/redis.js";
import { cacheKey, ResponseCache } from "../../src/services/cache.js";
import { RateLimiter } from "../../src/services/rateLimiter.js";
import { requireEnv } from "./helpers.js";

// Same checks as the unit tests, against a real Redis, to catch anything the mock does differently.
describe("Redis services (real Redis)", () => {
  let redis: Redis;

  beforeAll(async () => {
    redis = createRedis(requireEnv("REDIS_URL"));
    await redis.flushdb();
  });

  afterAll(async () => {
    await redis.quit();
  });

  it("rate limiter blocks after the per-minute limit and sets counter expiry", async () => {
    const now = Date.UTC(2026, 11, 8, 10, 0, 15);
    const limiter = new RateLimiter(redis, () => now);
    const limits = { perMinute: 2, perDay: 100 };

    expect((await limiter.check("int-key", limits))?.allowed).toBe(true);
    expect((await limiter.check("int-key", limits))?.allowed).toBe(true);
    const blocked = await limiter.check("int-key", limits);
    expect(blocked).toMatchObject({ allowed: false, retryAfterSeconds: 45 });

    const ttl = await redis.ttl(`rl:int-key:m:${Math.floor(now / 60_000)}`);
    expect(ttl).toBeGreaterThan(0);
  });

  it("cache stores with a TTL and keeps apps apart", async () => {
    const cache = new ResponseCache(redis, 60);
    const request = { model: "default", messages: [{ role: "user", content: "hi" }] };
    const key1 = cacheKey({ apiKeyId: "app-1", request });

    await cache.set(key1, { answer: "one" });
    expect(await cache.get(key1)).toEqual({ answer: "one" });
    expect(await cache.get(cacheKey({ apiKeyId: "app-2", request }))).toBeNull();
    expect(await redis.ttl(key1)).toBeGreaterThan(0);
  });
});
