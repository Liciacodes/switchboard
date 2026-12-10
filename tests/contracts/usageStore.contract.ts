import { beforeEach, describe, expect, it } from "vitest";
import type { UsageEntry, UsageStore } from "../../src/stores/usageStore.js";

/**
 * Behaviour every UsageStore must have. Run against the in-memory store in unit
 * tests and against Postgres in integration tests, so both count the same way.
 */
export function usageStoreContract(
  name: string,
  makeStore: () => Promise<{ store: UsageStore; apiKeyId: string; otherApiKeyId: string }>,
): void {
  describe(`UsageStore contract: ${name}`, () => {
    let store: UsageStore;
    let apiKeyId: string;
    let otherApiKeyId: string;

    beforeEach(async () => {
      ({ store, apiKeyId, otherApiKeyId } = await makeStore());
    });

    const since = new Date("2026-11-01T00:00:00.000Z");
    const until = new Date("2026-12-01T00:00:00.000Z");
    const days = { since, until, bucket: "day" } as const;
    const record = (requestId: string, at: string, fields: Partial<UsageEntry> = {}) =>
      store.record({
        requestId,
        apiKeyId,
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
        createdAt: new Date(at),
        ...fields,
      });
    const failed = (provider: string, latencyMs: number): Partial<UsageEntry> => ({
      provider,
      latencyMs,
      status: "error",
      httpStatus: 503,
      error: "unavailable",
      promptTokens: null,
      completionTokens: null,
    });

    it("returns zeros when there is no usage", async () => {
      expect(await store.summary(days)).toEqual({
        totals: {
          requests: 0,
          errors: 0,
          cacheHits: 0,
          avgLatencyMs: null,
          minLatencyMs: null,
          maxLatencyMs: null,
          fallbacks: 0,
          fallbacksAnswered: 0,
        },
        byProvider: [],
        buckets: [],
        fallbackRoutes: [],
        topKeys: [],
      });
    });

    it("counts each request once, however many providers it tried", async () => {
      // A: Groq fails, Gemini answers (400 ms end to end). B: Groq answers. C: cache hit. D: everything fails.
      await record("A", "2026-11-01T10:00:00.000Z", failed("groq", 100));
      await record("A", "2026-11-01T10:00:00.100Z", { provider: "gemini", model: "gemini-big", latencyMs: 300 });
      await record("B", "2026-11-01T11:00:00.000Z", { latencyMs: 200 });
      await record("C", "2026-11-01T12:00:00.000Z", { provider: null, model: "default", cacheHit: true, latencyMs: 2, promptTokens: null, completionTokens: null });
      await record("D", "2026-11-01T13:00:00.000Z", failed("groq", 50));
      await record("D", "2026-11-01T13:00:00.050Z", failed("gemini", 60));

      const summary = await store.summary(days);
      // Average over the 3 answered requests: (400 + 200 + 2) / 3 = 200.67
      expect(summary.totals).toEqual({
        requests: 4,
        errors: 1,
        cacheHits: 1,
        avgLatencyMs: 201,
        minLatencyMs: 2,
        maxLatencyMs: 400,
        fallbacks: 2,
        fallbacksAnswered: 1,
      });
      expect(summary.byProvider).toEqual([
        { provider: "gemini", answered: 1, failedAttempts: 1 },
        { provider: "groq", answered: 1, failedAttempts: 2 },
      ]);
      expect(summary.buckets).toEqual([
        {
          start: "2026-11-01T00:00:00.000Z",
          requests: 4,
          cacheHits: 1,
          errors: 1,
          fallbacks: 2,
          avgLatencyMs: 201,
          answeredBy: { gemini: 1, groq: 1 },
        },
      ]);
      // The path that ended with an answer first; the one nobody answered last.
      expect(summary.fallbackRoutes).toEqual([
        { from: "groq", to: "gemini", requests: 1 },
        { from: "groq", to: null, requests: 1 },
      ]);
      expect(summary.topKeys).toEqual([{ apiKeyId, requests: 4 }]);
    });

    it("groups by UTC day, puts a request on the day it started, and ignores usage outside the window", async () => {
      await record("old", "2026-10-31T23:59:59.999Z");
      await record("midnight", "2026-11-01T23:59:59.900Z", failed("groq", 100));
      await record("midnight", "2026-11-02T00:00:00.100Z", { provider: "gemini" });
      await record("next", "2026-11-02T09:00:00.000Z", { provider: null, cacheHit: true });
      await record("too-new", "2026-12-01T00:00:00.000Z");

      const summary = await store.summary(days);
      expect(summary.totals.requests).toBe(2);
      expect(summary.buckets).toEqual([
        { start: "2026-11-01T00:00:00.000Z", requests: 1, cacheHits: 0, errors: 0, fallbacks: 1, avgLatencyMs: 200, answeredBy: { gemini: 1 } },
        { start: "2026-11-02T00:00:00.000Z", requests: 1, cacheHits: 1, errors: 0, fallbacks: 0, avgLatencyMs: 100, answeredBy: {} },
      ]);
      expect(summary.byProvider.map((p) => p.provider)).toEqual(["gemini", "groq"]);
    });

    it("groups by hour when asked", async () => {
      await record("a", "2026-11-01T10:05:00.000Z", { latencyMs: 100 });
      await record("b", "2026-11-01T10:59:59.999Z", { latencyMs: 300 });
      await record("c", "2026-11-01T11:00:00.000Z", { provider: "gemini" });

      const summary = await store.summary({ since, until, bucket: "hour" });
      expect(summary.buckets.map(({ start, requests, avgLatencyMs }) => ({ start, requests, avgLatencyMs }))).toEqual([
        { start: "2026-11-01T10:00:00.000Z", requests: 2, avgLatencyMs: 200 },
        { start: "2026-11-01T11:00:00.000Z", requests: 1, avgLatencyMs: 100 },
      ]);
      expect(summary.buckets[1]?.answeredBy).toEqual({ gemini: 1 });
    });

    it("ranks keys by requests, counting a fallback once", async () => {
      await record("x1", "2026-11-03T10:00:00.000Z", { apiKeyId: otherApiKeyId });
      await record("y1", "2026-11-03T10:00:00.000Z", failed("groq", 10));
      await record("y1", "2026-11-03T10:00:01.000Z", { provider: "gemini" });
      await record("y2", "2026-11-03T11:00:00.000Z");

      expect((await store.summary(days)).topKeys).toEqual([
        { apiKeyId, requests: 2 },
        { apiKeyId: otherApiKeyId, requests: 1 },
      ]);
    });

    describe("requests()", () => {
      // A: Groq times out, Gemini answers. B: cache hit (other key). C: Groq answers. D: everything fails.
      beforeEach(async () => {
        await record("req-a", "2026-11-01T10:00:00.000Z", { ...failed("groq", 15_000), httpStatus: null, error: "timeout: timed out after 15000 ms" });
        await record("req-a", "2026-11-01T10:00:00.900Z", { provider: "gemini", model: "gemini-big", latencyMs: 820 });
        await record("req-b", "2026-11-01T10:01:00.000Z", { apiKeyId: otherApiKeyId, provider: null, model: "default", cacheHit: true, latencyMs: 9 });
        await record("req-c", "2026-11-01T10:02:00.000Z", { latencyMs: 600 });
        await record("req-d", "2026-11-01T10:03:00.000Z", failed("groq", 50));
        await record("req-d", "2026-11-01T10:03:00.100Z", failed("gemini", 60));
      });

      const ids = async (filter: Omit<Parameters<UsageStore["requests"]>[0], "limit">, limit = 50) =>
        (await store.requests({ limit, ...filter })).map((r) => r.requestId);

      it("returns one record per request, newest first, with its attempts oldest first", async () => {
        const requests = await store.requests({ limit: 50 });
        expect(requests.map((r) => r.requestId)).toEqual(["req-d", "req-c", "req-b", "req-a"]);

        const a = requests[3]!;
        expect(a).toMatchObject({
          requestId: "req-a",
          apiKeyId,
          requestedModel: "default",
          at: new Date("2026-11-01T10:00:00.000Z"),
          answeredBy: "gemini",
          ok: true,
          cacheHit: false,
          fallback: true,
          latencyMs: 15_820,
        });
        expect(a.attempts.map((e) => [e.provider, e.status, e.httpStatus])).toEqual([
          ["groq", "error", null],
          ["gemini", "success", 200],
        ]);
        expect(a.attempts[0]).toMatchObject({ error: "timeout: timed out after 15000 ms", latencyMs: 15_000 });

        expect(requests[0]).toMatchObject({ answeredBy: null, ok: false, fallback: true, latencyMs: 110 });
        expect(requests[2]).toMatchObject({ answeredBy: null, ok: true, cacheHit: true, fallback: false, apiKeyId: otherApiKeyId });
      });

      it("stops at the limit", async () => {
        expect(await ids({}, 2)).toEqual(["req-d", "req-c"]);
      });

      it("filters by who answered, with cache as a provider", async () => {
        expect(await ids({ provider: "gemini" })).toEqual(["req-a"]);
        expect(await ids({ provider: "groq" })).toEqual(["req-c"]);
        expect(await ids({ provider: "cache" })).toEqual(["req-b"]);
        expect(await ids({ provider: "openrouter" })).toEqual([]);
      });

      it("filters by status: ok includes fallbacks that got an answer", async () => {
        expect(await ids({ status: "ok" })).toEqual(["req-c", "req-b", "req-a"]);
        expect(await ids({ status: "error" })).toEqual(["req-d"]);
        expect(await ids({ status: "fallback" })).toEqual(["req-d", "req-a"]);
      });

      it("filters by key and by cache", async () => {
        expect(await ids({ apiKeyId: otherApiKeyId })).toEqual(["req-b"]);
        expect(await ids({ cache: "hit" })).toEqual(["req-b"]);
        expect(await ids({ cache: "miss" })).toEqual(["req-d", "req-c", "req-a"]);
      });

      it("searches by the start of the request id, taking % and _ literally", async () => {
        expect(await ids({ q: "req-a" })).toEqual(["req-a"]);
        expect(await ids({ q: "req-" })).toHaveLength(4);
        expect(await ids({ q: "req%" })).toEqual([]);
        expect(await ids({ q: "req_a" })).toEqual([]);
        expect(await ids({ q: "eq-a" })).toEqual([]);
      });

      it("combines filters", async () => {
        expect(await ids({ status: "fallback", provider: "gemini", cache: "miss", apiKeyId })).toEqual(["req-a"]);
        expect(await ids({ status: "error", provider: "groq" })).toEqual([]);
      });
    });

    it("returns recent entries newest first, up to the limit", async () => {
      await record("r1", "2026-11-01T10:00:00.000Z");
      await record("r2", "2026-11-01T10:00:02.000Z", failed("groq", 80));
      await record("r3", "2026-11-01T10:00:01.000Z");

      const rows = await store.recent(2);
      expect(rows.map((r) => r.requestId)).toEqual(["r2", "r3"]);
      expect(rows[0]).toMatchObject({ apiKeyId, provider: "groq", status: "error", httpStatus: 503, error: "unavailable", latencyMs: 80 });
      expect(rows[0]?.id).toEqual(expect.any(String));
      expect(rows[0]?.createdAt).toEqual(new Date("2026-11-01T10:00:02.000Z"));
    });
  });
}
