import { beforeEach, describe, expect, it } from "vitest";
import type { Redis } from "../src/db/redis.js";
import { cacheKey, ResponseCache } from "../src/services/cache.js";
import { makeBrokenRedis, makeMockRedis } from "./helpers/redis.js";

const request = {
  model: "default",
  messages: [{ role: "user", content: "Hello" }],
  temperature: 0,
};

describe("cacheKey", () => {
  it("is the same for the same key and request, whatever the field order", () => {
    const reordered = { temperature: 0, messages: [{ content: "Hello", role: "user" }], model: "default" };
    expect(cacheKey({ apiKeyId: "app-1", request })).toBe(cacheKey({ apiKeyId: "app-1", request: reordered }));
  });

  it("differs when a parameter changes", () => {
    expect(cacheKey({ apiKeyId: "app-1", request })).not.toBe(cacheKey({ apiKeyId: "app-1", request: { ...request, temperature: 1 } }));
  });

  it("differs when the messages change", () => {
    const other = { ...request, messages: [{ role: "user", content: "Hello!" }] };
    expect(cacheKey({ apiKeyId: "app-1", request })).not.toBe(cacheKey({ apiKeyId: "app-1", request: other }));
  });

  it("differs for different API keys sending the identical request", () => {
    expect(cacheKey({ apiKeyId: "app-1", request })).not.toBe(cacheKey({ apiKeyId: "app-2", request }));
  });
});

describe("ResponseCache", () => {
  let redis: Redis;
  let cache: ResponseCache;

  beforeEach(async () => {
    redis = await makeMockRedis();
    cache = new ResponseCache(redis, 3600);
  });

  it("misses, then hits after a set", async () => {
    const key = cacheKey({ apiKeyId: "app-1", request });
    expect(await cache.get(key)).toBeNull();
    await cache.set(key, { answer: "Hi there" });
    expect(await cache.get(key)).toEqual({ answer: "Hi there" });
  });

  it("stores entries with the configured TTL", async () => {
    const key = cacheKey({ apiKeyId: "app-1", request });
    await cache.set(key, { answer: "Hi" });
    const ttl = await redis.ttl(key);
    expect(ttl).toBeGreaterThan(3590);
    expect(ttl).toBeLessThanOrEqual(3600);
  });

  it("never gives one app's cached answer to another app", async () => {
    await cache.set(cacheKey({ apiKeyId: "app-1", request }), { answer: "for app 1" });

    expect(await cache.get(cacheKey({ apiKeyId: "app-2", request }))).toBeNull();
    expect(await cache.get(cacheKey({ apiKeyId: "app-1", request }))).toEqual({ answer: "for app 1" });
  });

  it("treats a Redis outage as a miss, and a failed write as harmless", async () => {
    const broken = new ResponseCache(makeBrokenRedis(), 3600);
    await expect(broken.set("k", { answer: "x" })).resolves.toBeUndefined();
    await expect(broken.get("k")).resolves.toBeNull();
  });
});
