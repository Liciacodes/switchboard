import { describe, expect, it } from "vitest";
import { MemoryUsageStore, truncateError, type UsageEntry } from "../src/stores/usageStore.js";
import { usageStoreContract } from "./contracts/usageStore.contract.js";

usageStoreContract("memory", async () => ({ store: new MemoryUsageStore(), apiKeyId: "key-1", otherApiKeyId: "key-2" }));

const entry: UsageEntry = {
  requestId: "req-1",
  apiKeyId: "key-1",
  provider: "groq",
  requestedModel: "default",
  model: "llama-3.3-70b-versatile",
  latencyMs: 123.6,
  promptTokens: 10,
  completionTokens: 20,
  cacheHit: false,
  status: "success",
  httpStatus: 200,
  error: null,
};

describe("usage store", () => {
  it("records entries with whole-millisecond latency", async () => {
    const store = new MemoryUsageStore();
    await store.record(entry);
    expect(store.entries).toEqual([{ ...entry, latencyMs: 124, id: expect.any(String), createdAt: expect.any(Date) }]);
  });

  it("lists at most 5 top keys", async () => {
    const store = new MemoryUsageStore();
    for (let i = 0; i < 7; i++) {
      for (let n = 0; n <= i; n++) await store.record({ ...entry, requestId: `k${i}-${n}`, apiKeyId: `key-${i}` });
    }
    const { topKeys } = await store.summary({ since: new Date(0), until: new Date(Date.now() + 1_000), bucket: "day" });
    expect(topKeys.map((k) => [k.apiKeyId, k.requests])).toEqual([
      ["key-6", 7],
      ["key-5", 6],
      ["key-4", 5],
      ["key-3", 4],
      ["key-2", 3],
    ]);
  });

  it("caps very long error messages at 1000 characters", () => {
    const long = "x".repeat(5_000);
    const cut = truncateError(long);
    expect(cut).toHaveLength(1_000);
    expect(cut?.endsWith("…")).toBe(true);
    expect(truncateError("short")).toBe("short");
    expect(truncateError(null)).toBeNull();
  });
});
