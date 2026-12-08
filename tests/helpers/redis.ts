import RedisMock from "ioredis-mock";
import type { Redis } from "../../src/db/redis.js";

/** An in-memory Redis for unit tests, emptied so each test starts clean. */
export async function makeMockRedis(): Promise<Redis> {
  const redis = new RedisMock() as unknown as Redis;
  await redis.flushall();
  return redis;
}

/** A Redis whose every command fails, to test behaviour during an outage. */
export function makeBrokenRedis(): Redis {
  const fail = () => Promise.reject(new Error("connection refused"));
  const brokenMulti = { incr: () => brokenMulti, expire: () => brokenMulti, decr: () => brokenMulti, exec: fail };
  return { get: fail, set: fail, ping: fail, multi: () => brokenMulti } as unknown as Redis;
}
