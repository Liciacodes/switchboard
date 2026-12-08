import { beforeEach, describe, expect, it } from "vitest";
import type { UsageEntry, UsageStore } from "../../src/stores/usageStore.js";

/**
 * Behaviour every UsageStore must have. Run against the in-memory store in unit
 * tests and against Postgres in integration tests, so both count the same way.
 */
export function usageStoreContract(name: string, makeStore: () => Promise<{ store: UsageStore; apiKeyId: string }>): void {
  describe(`UsageStore contract: ${name}`, () => {
    let store: UsageStore;
    let apiKeyId: string;

    beforeEach(async () => {
      ({ store, apiKeyId } = await makeStore());
    });

    const since = new Date("2026-11-01T00:00:00.000Z");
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
      expect(await store.summary(since)).toEqual({
        totals: { requests: 0, errors: 0, cacheHits: 0, avgLatencyMs: null },
        byProvider: [],
        perDay: [],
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

      const summary = await store.summary(since);
      // Average over the 3 answered requests: (400 + 200 + 2) / 3 = 200.67
      expect(summary.totals).toEqual({ requests: 4, errors: 1, cacheHits: 1, avgLatencyMs: 201 });
      expect(summary.byProvider).toEqual([
        { provider: "gemini", answered: 1, failedAttempts: 1 },
        { provider: "groq", answered: 1, failedAttempts: 2 },
      ]);
      expect(summary.perDay).toEqual([{ date: "2026-11-01", requests: 4, cacheHits: 1, errors: 1 }]);
    });

    it("groups by UTC day, puts a request on the day it started, and ignores usage before `since`", async () => {
      await record("old", "2026-10-31T23:59:59.999Z");
      await record("midnight", "2026-11-01T23:59:59.900Z", failed("groq", 100));
      await record("midnight", "2026-11-02T00:00:00.100Z", { provider: "gemini" });
      await record("next", "2026-11-02T09:00:00.000Z", { provider: null, cacheHit: true });

      const summary = await store.summary(since);
      expect(summary.totals.requests).toBe(2); // "old" is before since
      expect(summary.perDay).toEqual([
        { date: "2026-11-01", requests: 1, cacheHits: 0, errors: 0 },
        { date: "2026-11-02", requests: 1, cacheHits: 1, errors: 0 },
      ]);
      expect(summary.byProvider.map((p) => p.provider)).toEqual(["gemini", "groq"]);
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
