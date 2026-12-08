import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryUsageStore, type UsageStore } from "../src/stores/usageStore.js";
import { hello, makeTestApp } from "./helpers/app.js";
import { fakeProvider } from "./helpers/providers.js";
import { makeBrokenRedis } from "./helpers/redis.js";

// End-to-end through HTTP: real Express app, fake providers, in-memory Redis and stores.
// No network calls anywhere.

afterEach(() => {
  vi.restoreAllMocks();
});

const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});
const post = (app: Parameters<typeof request>[0], key: string | null, body: unknown = hello) => {
  const req = request(app).post("/v1/chat/completions");
  if (key) req.set("Authorization", `Bearer ${key}`);
  return req.send(body as object);
};

describe("POST /v1/chat/completions: success and caching", () => {
  it("answers in OpenAI format with MISS, provider, request id and rate limit headers", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq"), fakeProvider("gemini")] });
    const { key } = await t.newKey();

    const res = await post(t.app, key);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      object: "chat.completion",
      model: "groq-big",
      choices: [{ index: 0, message: { role: "assistant", content: "groq says hi" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
    });
    expect(res.headers["x-cache"]).toBe("MISS");
    expect(res.headers["x-switchboard-provider"]).toBe("groq");
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers["x-ratelimit-remaining-minute"]).toBe("99");
    expect(res.headers["x-ratelimit-remaining-day"]).toBe("999");
  });

  it("logs the attempt with key, provider, both model names, tokens and the request id", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const { key, id } = await t.newKey();

    const res = await post(t.app, key);

    expect(t.usage.entries).toHaveLength(1);
    expect(t.usage.entries[0]).toMatchObject({
      requestId: res.headers["x-request-id"],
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
    expect(t.usage.entries[0]?.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("serves the same request from the cache the second time (HIT) without calling a provider", async () => {
    const groq = fakeProvider("groq");
    const t = await makeTestApp({ providers: [groq] });
    const { key } = await t.newKey();

    const first = await post(t.app, key);
    const second = await post(t.app, key);

    expect(second.status).toBe(200);
    expect(second.headers["x-cache"]).toBe("HIT");
    expect(second.headers["x-switchboard-provider"]).toBe("groq");
    expect(second.body).toEqual(first.body);
    expect(groq.chat).toHaveBeenCalledTimes(1);
    expect(t.usage.entries[1]).toMatchObject({ cacheHit: true, provider: null, requestedModel: "default", model: "default", status: "success" });
  });

  it("does not share cached answers between API keys", async () => {
    const groq = fakeProvider("groq");
    const t = await makeTestApp({ providers: [groq] });
    const app1 = await t.newKey();
    const app2 = await t.newKey();

    await post(t.app, app1.key);
    const res = await post(t.app, app2.key);

    expect(res.headers["x-cache"]).toBe("MISS");
    expect(groq.chat).toHaveBeenCalledTimes(2);
  });

  it("treats a changed parameter as a different request", async () => {
    const groq = fakeProvider("groq");
    const t = await makeTestApp({ providers: [groq] });
    const { key } = await t.newKey();

    await post(t.app, key, { ...hello, temperature: 0 });
    const res = await post(t.app, key, { ...hello, temperature: 1 });

    expect(res.headers["x-cache"]).toBe("MISS");
  });

  it("skips the cache when the caller sends Cache-Control: no-cache", async () => {
    const groq = fakeProvider("groq");
    const t = await makeTestApp({ providers: [groq] });
    const { key } = await t.newKey();

    await post(t.app, key);
    const res = await post(t.app, key).set("Cache-Control", "no-cache");

    expect(res.headers["x-cache"]).toBe("MISS");
    expect(groq.chat).toHaveBeenCalledTimes(2);
  });

  it("keeps a caller's own X-Request-Id", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const { key } = await t.newKey();
    const res = await post(t.app, key).set("X-Request-Id", "my-trace-123");
    expect(res.headers["x-request-id"]).toBe("my-trace-123");
    expect(t.usage.entries[0]?.requestId).toBe("my-trace-123");
  });
});

describe("POST /v1/chat/completions: fallback", () => {
  it("falls back to the next provider and logs both attempts under one request id", async () => {
    quiet();
    const t = await makeTestApp({ providers: [fakeProvider("groq", 503), fakeProvider("gemini")] });
    const { key } = await t.newKey();

    const res = await post(t.app, key);

    expect(res.status).toBe(200);
    expect(res.headers["x-switchboard-provider"]).toBe("gemini");
    expect(res.body.choices[0].message.content).toBe("gemini says hi");
    expect(t.usage.entries.map((e) => [e.provider, e.model, e.status, e.httpStatus])).toEqual([
      ["groq", "groq-big", "error", 503],
      ["gemini", "gemini-big", "success", 200],
    ]);
    expect(new Set(t.usage.entries.map((e) => e.requestId)).size).toBe(1);
    expect(t.usage.entries[0]?.error).toMatch(/503/);
  });

  it("falls back after a provider timeout", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq", "timeout"), fakeProvider("gemini")] });
    const { key } = await t.newKey();
    const res = await post(t.app, key);
    expect(res.headers["x-switchboard-provider"]).toBe("gemini");
    expect(t.usage.entries[0]).toMatchObject({ provider: "groq", status: "error", httpStatus: null });
  });

  it("passes a provider's 400 straight back without trying another provider, and does not cache it", async () => {
    const gemini = fakeProvider("gemini");
    const t = await makeTestApp({ providers: [fakeProvider("groq", 400), gemini] });
    const { key } = await t.newKey();

    const res = await post(t.app, key);

    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ type: "invalid_request_error", code: "provider_rejected_request" });
    expect(gemini.chat).not.toHaveBeenCalled();
    expect(t.usage.entries).toHaveLength(1);
    expect(t.usage.entries[0]).toMatchObject({ provider: "groq", status: "error", httpStatus: 400 });
  });

  it("returns 502 when every provider fails, logs every attempt, and caches nothing", async () => {
    quiet();
    const groq = fakeProvider("groq", 500);
    const t = await makeTestApp({ providers: [groq, fakeProvider("gemini", 429), fakeProvider("openrouter", "network")] });
    const { key } = await t.newKey();

    const res = await post(t.app, key);
    expect(res.status).toBe(502);
    expect(res.body.error).toMatchObject({ type: "server_error", code: "all_providers_failed" });
    expect(t.usage.entries.map((e) => [e.provider, e.status])).toEqual([
      ["groq", "error"],
      ["gemini", "error"],
      ["openrouter", "error"],
    ]);

    await post(t.app, key);
    expect(groq.chat).toHaveBeenCalledTimes(2); // not served from cache
  });
});

describe("POST /v1/chat/completions: errors", () => {
  it("401s without an API key, and logs no usage", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const res = await post(t.app, null);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("invalid_api_key");
    expect(t.usage.entries).toHaveLength(0);
  });

  it("401s for a revoked key", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const { key, id } = await t.newKey();
    await t.keyStore.revoke(id);
    expect((await post(t.app, key)).status).toBe(401);
  });

  it.each([
    ["no messages", { model: "default" }, "messages"],
    ["empty messages", { model: "default", messages: [] }, "messages"],
    ["no model", { messages: hello.messages }, "model"],
    ["a bad role", { model: "default", messages: [{ role: "robot", content: "x" }] }, "messages.0.role"],
    ["temperature out of range", { ...hello, temperature: 5 }, "temperature"],
  ])("400s for %s, naming the parameter", async (_label, body, param) => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const { key } = await t.newKey();
    const res = await post(t.app, key, body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ type: "invalid_request_error", param });
  });

  it("400s for stream: true, explaining it is not supported yet", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const { key } = await t.newKey();
    const res = await post(t.app, key, { ...hello, stream: true });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ param: "stream" });
    expect(res.body.error.message).toMatch(/Streaming is not supported yet/);
  });

  it("400s for a body that is not valid JSON", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const { key } = await t.newKey();
    const res = await request(t.app)
      .post("/v1/chat/completions")
      .set("Authorization", `Bearer ${key}`)
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/not valid JSON/);
  });

  it("404s for an unknown model, with OpenAI's model_not_found code", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const { key } = await t.newKey();
    const res = await post(t.app, key, { ...hello, model: "gpt-9" });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("model_not_found");
  });

  it("404s in OpenAI format for an unknown route", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const res = await request(t.app).get("/v1/nope");
    expect(res.status).toBe(404);
    expect(res.body.error.message).toMatch(/No route for GET \/v1\/nope/);
  });
});

describe("POST /v1/chat/completions: rate limits", () => {
  it("429s with Retry-After once a key's per-minute limit is used", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const { key } = await t.newKey({ rpmLimit: 2 });

    expect((await post(t.app, key)).status).toBe(200);
    expect((await post(t.app, key)).status).toBe(200); // a cache HIT still counts
    const res = await post(t.app, key);

    expect(res.status).toBe(429);
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect(Number(res.headers["retry-after"])).toBeLessThanOrEqual(60);
    expect(res.headers["x-ratelimit-remaining-minute"]).toBe("0");
    expect(res.body.error).toMatchObject({ type: "rate_limit_error", code: "rate_limit_exceeded" });
    expect(res.body.error.message).toMatch(/per minute/);
  });

  it("limits each key on its own", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("groq")] });
    const limited = await t.newKey({ rpmLimit: 1 });
    const other = await t.newKey({ rpmLimit: 1 });
    await post(t.app, limited.key);
    expect((await post(t.app, limited.key)).status).toBe(429);
    expect((await post(t.app, other.key)).status).toBe(200);
  });
});

describe("POST /v1/chat/completions: failures that must not break requests", () => {
  it("still answers when Redis is down (no rate limit, no cache), and logs errors", async () => {
    const errors = quiet();
    const t = await makeTestApp({ providers: [fakeProvider("groq")], redis: makeBrokenRedis() });
    const { key } = await t.newKey();

    const res = await post(t.app, key);

    expect(res.status).toBe(200);
    expect(res.headers["x-cache"]).toBe("MISS");
    expect(res.headers["x-ratelimit-remaining-minute"]).toBeUndefined();
    const messages = errors.mock.calls.map((c) => JSON.parse(String(c[0])).msg);
    expect(messages).toEqual(expect.arrayContaining(["rate limiter unavailable, allowing request", "cache read failed, treating as a miss"]));
  });

  it("still answers when the usage log cannot be written, and logs an error", async () => {
    const errors = quiet();
    const failingStore: UsageStore = Object.assign(new MemoryUsageStore(), { record: () => Promise.reject(new Error("db down")) });
    const t = await makeTestApp({ providers: [fakeProvider("groq")], usageStore: failingStore });
    const { key } = await t.newKey();

    const res = await post(t.app, key);
    await new Promise((resolve) => setImmediate(resolve)); // let the background write fail

    expect(res.status).toBe(200);
    const messages = errors.mock.calls.map((c) => JSON.parse(String(c[0])).msg);
    expect(messages).toContain("could not write usage log");
  });
});

describe("GET /health", () => {
  it("200s when Postgres and Redis both answer", async () => {
    const t = await makeTestApp({ providers: [] });
    const res = await request(t.app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok", checks: { postgres: "ok", redis: "ok" } });
  });

  it("503s and names Postgres when the database check fails, without leaking details", async () => {
    quiet();
    const t = await makeTestApp({ providers: [], checkDatabase: () => Promise.reject(new Error("password authentication failed")) });
    const res = await request(t.app).get("/health");
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "error", checks: { postgres: "error", redis: "ok" } });
    expect(JSON.stringify(res.body)).not.toContain("password");
  });

  it("503s and names Redis when Redis is down", async () => {
    quiet();
    const t = await makeTestApp({ providers: [], redis: makeBrokenRedis() });
    const res = await request(t.app).get("/health");
    expect(res.status).toBe(503);
    expect(res.body.checks).toEqual({ postgres: "ok", redis: "error" });
  });

  it("needs no API key", async () => {
    const t = await makeTestApp({ providers: [] });
    expect((await request(t.app).get("/health")).status).toBe(200);
  });
});
