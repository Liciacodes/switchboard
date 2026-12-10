import type { Config } from "../../src/config/env.js";
import type { ModelAliases } from "../../src/config/models.js";
import { createApp } from "../../src/app.js";
import type { Redis } from "../../src/db/redis.js";
import { generateApiKey } from "../../src/lib/apiKeys.js";
import type { Provider } from "../../src/providers/types.js";
import { MemoryKeyStore } from "../../src/stores/keyStore.js";
import { MemoryUsageStore, type UsageStore } from "../../src/stores/usageStore.js";
import { makeMockRedis } from "./redis.js";

export const testConfig: Config = {
  env: "test",
  port: 0,
  trustProxy: false,
  databaseUrl: "postgresql://unused",
  databaseCaCert: undefined,
  redisUrl: "redis://unused",
  providers: { order: ["groq", "gemini", "openrouter"], timeoutMs: 200, apiKeys: {} },
  rateLimit: { perMinute: 100, perDay: 1000 },
  cache: { ttlSeconds: 60 },
  adminToken: undefined,
};

export const testAliases: ModelAliases = {
  default: { groq: "groq-big", gemini: "gemini-big", openrouter: "or-big" },
};

/**
 * A complete Switchboard app wired to in-memory parts and fake providers.
 * Returns everything a test may want to inspect.
 */
export async function makeTestApp(options: {
  providers: Provider[];
  redis?: Redis;
  usageStore?: UsageStore;
  checkDatabase?: () => Promise<unknown>;
  /** Turns the admin API on with this token. */
  adminToken?: string;
}) {
  const keyStore = new MemoryKeyStore();
  const usage = new MemoryUsageStore();
  const redis = options.redis ?? (await makeMockRedis());
  const app = createApp({
    config: { ...testConfig, adminToken: options.adminToken },
    keyStore,
    usageStore: options.usageStore ?? usage,
    redis,
    providers: options.providers,
    checkDatabase: options.checkDatabase ?? (async () => 1),
    aliases: testAliases,
  });

  /** Creates a key and returns the full "sb_..." value to send. */
  async function newKey(limits: { rpmLimit?: number; rpdLimit?: number } = {}) {
    const generated = generateApiKey();
    const record = await keyStore.create({ name: "test", prefix: generated.prefix, hash: generated.hash, ...limits });
    return { key: generated.key, id: record.id };
  }

  return { app, keyStore, usage, redis, newKey };
}

export const hello = { model: "default", messages: [{ role: "user", content: "Hello" }] };
