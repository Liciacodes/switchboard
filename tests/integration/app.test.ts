import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { createRedis, type Redis } from "../../src/db/redis.js";
import { generateApiKey } from "../../src/lib/apiKeys.js";
import type { Provider } from "../../src/providers/types.js";
import { PrismaKeyStore } from "../../src/stores/keyStore.js";
import { PrismaUsageStore } from "../../src/stores/usageStore.js";
import { testAliases, testConfig } from "../helpers/app.js";
import { fakeProvider } from "../helpers/providers.js";
import { requireEnv, resetDatabase, testPrisma } from "./helpers.js";

// The whole app against a real Postgres and Redis. Only the providers are fake.

let redis: Redis;

beforeAll(() => {
  redis = createRedis(requireEnv("REDIS_URL"));
});

beforeEach(async () => {
  await resetDatabase();
  await redis.flushdb();
});

afterAll(async () => {
  await redis.quit();
  await testPrisma().$disconnect();
});

function makeApp(providers: Provider[]) {
  const prisma = testPrisma();
  return createApp({
    config: testConfig,
    keyStore: new PrismaKeyStore(prisma),
    usageStore: new PrismaUsageStore(prisma),
    redis,
    providers,
    checkDatabase: () => prisma.$queryRaw`SELECT 1`,
    aliases: testAliases,
  });
}

async function newKey(limits: { rpmLimit?: number } = {}) {
  const generated = generateApiKey();
  const record = await new PrismaKeyStore(testPrisma()).create({ name: "int", prefix: generated.prefix, hash: generated.hash, ...limits });
  return { key: generated.key, id: record.id };
}

/** Usage rows are written in the background, so wait until the expected number has landed. */
async function usageRows(requestId: string | undefined, expected: number) {
  if (!requestId) throw new Error("response had no X-Request-Id header");
  const deadline = Date.now() + 3_000;
  for (;;) {
    const rows = await testPrisma().usageLog.findMany({ where: { requestId }, orderBy: { createdAt: "asc" } });
    if (rows.length >= expected || Date.now() > deadline) return rows;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const hello = { model: "default", messages: [{ role: "user", content: "Hello" }] };
const chat = (app: ReturnType<typeof makeApp>, key: string) =>
  request(app).post("/v1/chat/completions").set("Authorization", `Bearer ${key}`).send(hello);

describe("Switchboard against real Postgres and Redis", () => {
  it("answers, writes the usage row to Postgres, and serves the repeat from Redis", async () => {
    const groq = fakeProvider("groq");
    const app = makeApp([groq]);
    const { key, id } = await newKey();

    const first = await chat(app, key);
    expect(first.status).toBe(200);
    expect(first.headers["x-cache"]).toBe("MISS");

    const [row] = await usageRows(first.headers["x-request-id"], 1);
    expect(row).toMatchObject({
      apiKeyId: id,
      provider: "groq",
      requestedModel: "default",
      model: "groq-big",
      promptTokens: 11,
      completionTokens: 7,
      cacheHit: false,
      status: "success",
      httpStatus: 200,
      error: null,
    });

    const second = await chat(app, key);
    expect(second.headers["x-cache"]).toBe("HIT");
    expect(second.body).toEqual(first.body);
    expect(groq.chat).toHaveBeenCalledTimes(1);

    const [hitRow] = await usageRows(second.headers["x-request-id"], 1);
    expect(hitRow).toMatchObject({ cacheHit: true, provider: null, requestedModel: "default" });
  });

  it("records the failed attempt and the fallback that answered, under one request id", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const app = makeApp([fakeProvider("groq", 503), fakeProvider("gemini")]);
    const { key } = await newKey();

    const res = await chat(app, key);
    expect(res.headers["x-switchboard-provider"]).toBe("gemini");

    const rows = await usageRows(res.headers["x-request-id"], 2);
    expect(rows.map((r) => [r.provider, r.model, r.status, r.httpStatus])).toEqual([
      ["groq", "groq-big", "error", 503],
      ["gemini", "gemini-big", "success", 200],
    ]);
    vi.restoreAllMocks();
  });

  it("enforces a key's per-minute limit with real Redis counters", async () => {
    const app = makeApp([fakeProvider("groq")]);
    const { key } = await newKey({ rpmLimit: 1 });

    expect((await chat(app, key)).status).toBe(200);
    const blocked = await chat(app, key);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("rejects a key revoked in Postgres", async () => {
    const app = makeApp([fakeProvider("groq")]);
    const { key, id } = await newKey();
    await new PrismaKeyStore(testPrisma()).revoke(id);
    expect((await chat(app, key)).status).toBe(401);
  });

  it("reports healthy when both Postgres and Redis answer", async () => {
    const res = await request(makeApp([])).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", checks: { postgres: "ok", redis: "ok" } });
  });
});
