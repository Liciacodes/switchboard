import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { looksLikeApiKey } from "../src/lib/apiKeys.js";
import type { UsageEntry } from "../src/stores/usageStore.js";
import { hello, makeTestApp } from "./helpers/app.js";
import { fakeProvider } from "./helpers/providers.js";

const TOKEN = "admin-token-for-tests-0123456789abcdef";
const auth = { Authorization: `Bearer ${TOKEN}` };

describe("admin key endpoints", () => {
  let t: Awaited<ReturnType<typeof makeTestApp>>;

  beforeEach(async () => {
    t = await makeTestApp({ providers: [fakeProvider("groq")], adminToken: TOKEN });
  });

  const createKey = (body: object) => request(t.app).post("/admin/keys").set(auth).send(body);

  it("is turned off unless ADMIN_TOKEN is set, and needs the token when it is", async () => {
    const off = await makeTestApp({ providers: [] });
    expect((await request(off.app).get("/admin/keys").set(auth)).status).toBe(403);
    expect((await request(t.app).get("/admin/keys")).status).toBe(401);
    expect((await request(t.app).get("/admin/keys").set("Authorization", "Bearer wrong")).status).toBe(401);
  });

  it("creates a key, returns it once, and the key works on the chat endpoint", async () => {
    const res = await createKey({ name: "  blog-backend  ", rpmLimit: 10, rpdLimit: 1000 });
    expect(res.status).toBe(201);
    expect(looksLikeApiKey(res.body.key)).toBe(true);
    expect(res.body.record).toMatchObject({ name: "blog-backend", rpmLimit: 10, rpdLimit: 1000, revokedAt: null });
    expect(res.body.key.startsWith(res.body.record.prefix)).toBe(true);
    expect(res.body.record).not.toHaveProperty("hash");

    const chat = await request(t.app).post("/v1/chat/completions").set("Authorization", `Bearer ${res.body.key}`).send(hello);
    expect(chat.status).toBe(200);
  });

  it("uses the default limits when none are given", async () => {
    const res = await createKey({ name: "defaults" });
    expect(res.body.record).toMatchObject({ rpmLimit: null, rpdLimit: null });
  });

  it.each([
    ["no name", {}, "name"],
    ["a blank name", { name: "   " }, "name"],
    ["a zero limit", { name: "x", rpmLimit: 0 }, "rpmLimit"],
    ["a fractional limit", { name: "x", rpdLimit: 1.5 }, "rpdLimit"],
    ["a limit sent as text", { name: "x", rpmLimit: "10" }, "rpmLimit"],
    ["an unknown field", { name: "x", hash: "abc" }, null],
  ])("rejects %s with 400", async (_label, body, param) => {
    const res = await createKey(body);
    expect(res.status).toBe(400);
    expect(res.body.error.type).toBe("invalid_request_error");
    if (param) expect(res.body.error.param).toBe(param);
    expect((await t.keyStore.list()).length).toBe(0);
  });

  it("lists keys newest first, never with a hash or the full key", async () => {
    const first = await createKey({ name: "first" });
    await createKey({ name: "second" });

    const res = await request(t.app).get("/admin/keys").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.keys.map((k: { name: string }) => k.name)).toEqual(["second", "first"]);
    expect(Object.keys(res.body.keys[0]).sort()).toEqual(
      ["createdAt", "id", "lastUsedAt", "name", "prefix", "revokedAt", "rpdLimit", "rpmLimit"].sort(),
    );
    expect(res.text).not.toContain("hash");
    expect(res.text).not.toContain(first.body.key);
  });

  it("revokes a key by id, after which it gets 401, and revoking again keeps the first date", async () => {
    const created = await createKey({ name: "to-revoke" });
    const id = created.body.record.id;

    const res = await request(t.app).post(`/admin/keys/${id}/revoke`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body.record.revokedAt).toEqual(expect.any(String));

    const chat = await request(t.app).post("/v1/chat/completions").set("Authorization", `Bearer ${created.body.key}`).send(hello);
    expect(chat.status).toBe(401);

    const again = await request(t.app).post(`/admin/keys/${id}/revoke`).set(auth);
    expect(again.body.record.revokedAt).toBe(res.body.record.revokedAt);
  });

  it("returns 404 for an unknown id, and does not accept a prefix", async () => {
    const created = await createKey({ name: "kept" });
    for (const target of ["00000000-0000-4000-8000-000000000000", created.body.record.prefix, "not-an-id"]) {
      const res = await request(t.app).post(`/admin/keys/${target}/revoke`).set(auth);
      expect(res.status).toBe(404);
    }
    expect((await t.keyStore.list())[0]?.revokedAt).toBeNull();
  });

  it("returns 404 for unknown admin paths", async () => {
    expect((await request(t.app).get("/admin/nothing").set(auth)).status).toBe(404);
  });
});

describe("admin usage endpoints", () => {
  let t: Awaited<ReturnType<typeof makeTestApp>>;
  let keyId: string;

  beforeEach(async () => {
    t = await makeTestApp({ providers: [fakeProvider("groq")], adminToken: TOKEN });
    ({ id: keyId } = await t.newKey());
  });

  const DAY = 24 * 60 * 60 * 1000;
  const todayUtc = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
  const record = (requestId: string, createdAt: Date, fields: Partial<UsageEntry> = {}) =>
    t.usage.record({
      requestId,
      apiKeyId: keyId,
      provider: "groq",
      requestedModel: "default",
      model: "groq-big",
      latencyMs: 100,
      promptTokens: 1,
      completionTokens: 1,
      cacheHit: false,
      status: "success",
      httpStatus: 200,
      error: null,
      createdAt,
      ...fields,
    });

  it("summarises the last 7 UTC days by default, with every day present and the 7 days before for comparison", async () => {
    const today = todayUtc();
    await record("a", new Date(today.getTime() + 1_000));
    await record("b", new Date(today.getTime() + 2_000), { provider: null, cacheHit: true, latencyMs: 2 });
    await record("c", new Date(today.getTime() - 3 * DAY + 1_000), { latencyMs: 300 });
    await record("last-week", new Date(today.getTime() - 7 * DAY));

    const res = await request(t.app).get("/admin/usage/summary").set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      range: "7d",
      bucket: "day",
      since: new Date(today.getTime() - 6 * DAY).toISOString(),
      until: new Date(today.getTime() + DAY).toISOString(),
    });
    expect(res.body.totals).toEqual({
      requests: 3,
      errors: 0,
      cacheHits: 1,
      avgLatencyMs: 134,
      minLatencyMs: 2,
      maxLatencyMs: 300,
      fallbacks: 0,
      fallbacksAnswered: 0,
      cacheHitRate: 1 / 3,
    });
    expect(res.body.previous).toMatchObject({ requests: 1, cacheHitRate: 0 });
    expect(res.body.byProvider).toEqual([{ provider: "groq", answered: 2, failedAttempts: 0 }]);

    expect(res.body.buckets).toHaveLength(7);
    expect(res.body.buckets.at(-1)).toEqual({
      start: today.toISOString(),
      requests: 2,
      cacheHits: 1,
      errors: 0,
      fallbacks: 0,
      avgLatencyMs: 51,
      answeredBy: { groq: 1 },
    });
    expect(res.body.buckets.at(-4)).toMatchObject({ requests: 1, answeredBy: { groq: 1 } });
    expect(res.body.buckets.at(-2)).toEqual({
      start: new Date(today.getTime() - DAY).toISOString(),
      requests: 0,
      cacheHits: 0,
      errors: 0,
      fallbacks: 0,
      avgLatencyMs: null,
      answeredBy: {},
    });
  });

  it("uses hourly buckets for the last 24 hours", async () => {
    const hour = new Date();
    hour.setUTCMinutes(0, 0, 0);
    await record("now", new Date(Date.now() - 60_000));
    await record("yesterday", new Date(Date.now() - 25 * 60 * 60 * 1000));

    const res = await request(t.app).get("/admin/usage/summary?range=24h").set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ range: "24h", bucket: "hour", until: new Date(hour.getTime() + 3_600_000).toISOString() });
    expect(res.body.buckets).toHaveLength(24);
    expect(res.body.buckets.at(-1).start).toBe(hour.toISOString());
    expect(res.body.totals.requests).toBe(1);
    expect(res.body.previous.requests).toBe(1);
  });

  it("accepts ?range=24h, 7d or 30d only", async () => {
    expect((await request(t.app).get("/admin/usage/summary?range=30d").set(auth)).body.buckets).toHaveLength(30);
    for (const range of ["1d", "7", "", "90d"]) {
      const res = await request(t.app).get(`/admin/usage/summary?range=${range}`).set(auth);
      expect(res.status).toBe(400);
      expect(res.body.error.param).toBe("range");
    }
  });

  it("reports fallback paths and the top keys with their name and prefix", async () => {
    const now = Date.now();
    await record("fell-back", new Date(now - 2_000), { status: "error", httpStatus: null, error: "timeout: timed out after 15000 ms" });
    await record("fell-back", new Date(now - 1_000), { provider: "gemini", model: "gemini-big", latencyMs: 800 });

    const res = await request(t.app).get("/admin/usage/summary").set(auth);
    expect(res.body.totals).toMatchObject({ requests: 1, fallbacks: 1, fallbacksAnswered: 1, avgLatencyMs: 900 });
    expect(res.body.fallbackRoutes).toEqual([{ from: "groq", to: "gemini", requests: 1 }]);
    expect(res.body.topKeys).toEqual([{ key: { id: keyId, name: "test", prefix: expect.stringMatching(/^sb_/) }, requests: 1 }]);
    expect(res.text).not.toContain("hash");
  });

  it("lists recent entries newest first, with the key's name and prefix", async () => {
    const now = Date.now();
    await record("first", new Date(now - 2_000));
    await record("second", new Date(now - 1_000), { status: "error", httpStatus: 503, error: "unavailable" });

    const res = await request(t.app).get("/admin/usage/recent?limit=1").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.rows).toHaveLength(1);
    expect(res.body.rows[0]).toMatchObject({
      requestId: "second",
      status: "error",
      httpStatus: 503,
      key: { id: keyId, name: "test", prefix: expect.stringMatching(/^sb_/) },
    });
    expect(res.text).not.toContain("hash");

    expect((await request(t.app).get("/admin/usage/recent").set(auth)).body.rows).toHaveLength(2);
    expect((await request(t.app).get("/admin/usage/recent?limit=201").set(auth)).status).toBe(400);
  });

  it("lists requests with their attempts and the key's name and prefix", async () => {
    const now = Date.now();
    await record("fell-back", new Date(now - 2_000), { status: "error", httpStatus: null, error: "timeout: timed out after 15000 ms" });
    await record("fell-back", new Date(now - 1_000), { provider: "gemini", model: "gemini-big", latencyMs: 820 });
    await record("plain", new Date(now - 5_000));

    const res = await request(t.app).get("/admin/usage/requests").set(auth);
    expect(res.status).toBe(200);
    expect(res.body.requests.map((r: { requestId: string }) => r.requestId)).toEqual(["fell-back", "plain"]);
    expect(res.body.requests[0]).toMatchObject({
      answeredBy: "gemini",
      ok: true,
      fallback: true,
      latencyMs: 920,
      key: { id: keyId, name: "test", prefix: expect.stringMatching(/^sb_/) },
    });
    expect(res.body.requests[0].attempts).toHaveLength(2);
    expect(res.text).not.toContain("hash");
  });

  it("passes the filters on, treating empty values as not given", async () => {
    const now = Date.now();
    await record("fell-back", new Date(now - 2_000), { status: "error", httpStatus: 503, error: "unavailable" });
    await record("fell-back", new Date(now - 1_000), { provider: "gemini" });
    await record("plain", new Date(now - 5_000));
    const ids = async (query: string) =>
      (await request(t.app).get(`/admin/usage/requests?${query}`).set(auth)).body.requests.map((r: { requestId: string }) => r.requestId);

    expect(await ids("status=fallback")).toEqual(["fell-back"]);
    expect(await ids("provider=groq&cache=miss")).toEqual(["plain"]);
    expect(await ids(`key=${keyId}&q=fell`)).toEqual(["fell-back"]);
    expect(await ids("provider=&status=&key=&cache=&q=%20")).toEqual(["fell-back", "plain"]);
    expect(await ids("limit=1")).toEqual(["fell-back"]);
  });

  it.each([
    ["limit=0", "limit"],
    ["limit=201", "limit"],
    ["status=failed", "status"],
    ["cache=yes", "cache"],
    ["key=not-a-uuid", "key"],
    ["provider=Groq!", "provider"],
    [`q=${"x".repeat(129)}`, "q"],
  ])("rejects ?%s with 400", async (query, param) => {
    const res = await request(t.app).get(`/admin/usage/requests?${query}`).set(auth);
    expect(res.status).toBe(400);
    expect(res.body.error.param).toBe(param);
  });

  it("needs the admin token", async () => {
    expect((await request(t.app).get("/admin/usage/summary")).status).toBe(401);
    expect((await request(t.app).get("/admin/usage/recent")).status).toBe(401);
    expect((await request(t.app).get("/admin/usage/requests")).status).toBe(401);
  });
});

describe("admin providers endpoint", () => {
  it("lists every known provider in PROVIDER_ORDER and says which have an API key, behind the admin token", async () => {
    const t = await makeTestApp({ providers: [fakeProvider("gemini")], adminToken: TOKEN });

    const res = await request(t.app).get("/admin/providers").set(auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      providers: [
        { name: "groq", configured: false },
        { name: "gemini", configured: true },
        { name: "openrouter", configured: false },
      ],
    });
    expect((await request(t.app).get("/admin/providers")).status).toBe(401);
  });
});
