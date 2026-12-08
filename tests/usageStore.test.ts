import { describe, expect, it } from "vitest";
import { MemoryUsageStore, truncateError, type UsageEntry } from "../src/stores/usageStore.js";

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
    expect(store.entries).toEqual([{ ...entry, latencyMs: 124 }]);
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
