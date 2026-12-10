import { afterAll, describe, expect, it } from "vitest";
import { PrismaKeyStore } from "../../src/stores/keyStore.js";
import { PrismaUsageStore } from "../../src/stores/usageStore.js";
import { keyStoreContract } from "../contracts/keyStore.contract.js";
import { usageStoreContract } from "../contracts/usageStore.contract.js";
import { resetDatabase, testPrisma } from "./helpers.js";

afterAll(async () => {
  await testPrisma().$disconnect();
});

keyStoreContract("postgres", async () => {
  await resetDatabase();
  return new PrismaKeyStore(testPrisma());
});

usageStoreContract("postgres", async () => {
  await resetDatabase();
  const keys = new PrismaKeyStore(testPrisma());
  const key = await keys.create({ name: "contract", prefix: "sb_contract01", hash: "contract-hash" });
  const other = await keys.create({ name: "contract-2", prefix: "sb_contract02", hash: "contract-hash-2" });
  return { store: new PrismaUsageStore(testPrisma()), apiKeyId: key.id, otherApiKeyId: other.id };
});

describe("PrismaUsageStore", () => {
  it("writes a usage row linked to its key", async () => {
    await resetDatabase();
    const key = await new PrismaKeyStore(testPrisma()).create({ name: "usage-test", prefix: "sb_usage0001", hash: "usage-hash" });

    await new PrismaUsageStore(testPrisma()).record({
      requestId: "req-int-1",
      apiKeyId: key.id,
      provider: "gemini",
      requestedModel: "default",
      model: "gemini-2.5-flash",
      latencyMs: 250.4,
      promptTokens: 12,
      completionTokens: 34,
      cacheHit: false,
      status: "error",
      httpStatus: 503,
      error: "x".repeat(2_000),
    });

    const rows = await testPrisma().usageLog.findMany({ where: { requestId: "req-int-1" } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ apiKeyId: key.id, provider: "gemini", requestedModel: "default", model: "gemini-2.5-flash", latencyMs: 250, status: "error", httpStatus: 503 });
    expect(rows[0]?.error).toHaveLength(1_000);
  });
});
