import { describe, expect, it } from "vitest";
import { checkDatabaseTarget, checkExistingKeys, checkLocalDatabaseUrl, confirmRemoteHost, DEMO_KEYS, generateDemoUsage, parseSeedArgs } from "../scripts/seed-demo.js";
import { MemoryUsageStore } from "../src/stores/usageStore.js";

const now = new Date("2026-12-10T15:30:00.000Z");
const keyIds = ["key-relay", "key-ask", "key-test"];
const generate = (seed = 7, days = 30) => generateDemoUsage({ now, days, keyIds, seed });

describe("demo usage generator", () => {
  it("gives the same data for the same seed, and different data for another", () => {
    expect(generate(7)).toEqual(generate(7));
    expect(generate(8)).not.toEqual(generate(7));
  });

  it("writes every entry inside the window, oldest first, for the demo keys only", () => {
    const entries = generate();
    const firstDay = new Date("2026-11-11T00:00:00.000Z");
    for (const e of entries) {
      expect(e.createdAt!.getTime()).toBeGreaterThanOrEqual(firstDay.getTime());
      expect(e.createdAt!.getTime()).toBeLessThanOrEqual(now.getTime());
      expect(keyIds).toContain(e.apiKeyId);
    }
    const times = entries.map((e) => e.createdAt!.getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it("makes about 2,000 requests over 30 days", () => {
    const requests = new Set(generate().map((e) => e.requestId)).size;
    expect(requests).toBeGreaterThan(1_500);
    expect(requests).toBeLessThan(2_800);
  });

  it("writes a fallback like the gateway does: same requestId, one attempt after the other", () => {
    const byRequest = new Map<string, ReturnType<typeof generate>>();
    for (const e of generate()) byRequest.set(e.requestId, [...(byRequest.get(e.requestId) ?? []), e]);
    const fallbacks = [...byRequest.values()].filter((attempts) => attempts.length > 1);
    expect(fallbacks.length).toBeGreaterThan(0);
    for (const [first, second] of fallbacks) {
      expect(first).toMatchObject({ provider: "groq", status: "error" });
      expect(second!.provider).toBe("gemini");
      // Each attempt is logged when it ends, so the second ends its own latency after the first.
      expect(second!.createdAt!.getTime() - first!.createdAt!.getTime()).toBe(second!.latencyMs);
      expect(second!.apiKeyId).toBe(first!.apiKeyId);
    }
  });

  it("covers every case the dashboard shows", async () => {
    const store = new MemoryUsageStore();
    for (const e of generate()) await store.record(e);
    const { totals, fallbackRoutes, topKeys } = await store.summary({ since: new Date(0), until: now, bucket: "day" });

    expect(totals.cacheHits / totals.requests).toBeGreaterThan(0.3);
    expect(totals.cacheHits / totals.requests).toBeLessThan(0.5);
    expect(totals.fallbacks).toBeGreaterThan(0);
    expect(totals.errors).toBeGreaterThan(0);
    expect(fallbackRoutes[0]).toMatchObject({ from: "groq", to: "gemini" });
    expect(fallbackRoutes.some((r) => r.to === null)).toBe(true);
    expect(topKeys.map((k) => k.apiKeyId)).toEqual(keyIds);

    const requests = await store.requests({ limit: 200 });
    expect(requests.some((r) => r.requestedModel.startsWith("groq/") && !r.ok)).toBe(true);
    expect(requests.some((r) => r.attempts.some((a) => a.httpStatus === null && a.error?.startsWith("timeout")))).toBe(true);
  });

  it("names three demo keys", () => {
    expect(DEMO_KEYS.map((k) => k.name)).toEqual(["relay-app", "ask-prod", "test-key"]);
  });
});

describe("seed:demo safety checks", () => {
  it("needs --yes, and accepts --days from 1 to 90", () => {
    expect(parseSeedArgs([])).toHaveProperty("error");
    expect(parseSeedArgs(["--yes"])).toEqual({ days: 30, reset: false, remoteHost: undefined });
    expect(parseSeedArgs(["--yes", "--days", "7"])).toEqual({ days: 7, reset: false, remoteHost: undefined });
    for (const days of ["0", "91", "1.5", "x"]) expect(parseSeedArgs(["--yes", "--days", days])).toHaveProperty("error");
    expect(parseSeedArgs(["--yes", "--force"])).toHaveProperty("error");
  });

  it("only writes to a database on localhost", () => {
    expect(checkLocalDatabaseUrl("postgresql://u:p@localhost:5432/db")).toBeNull();
    expect(checkLocalDatabaseUrl("postgresql://u:p@127.0.0.1:55432/db")).toBeNull();
    expect(checkLocalDatabaseUrl("postgresql://u:p@[::1]:5432/db")).toBeNull();
    expect(checkLocalDatabaseUrl("postgresql://u:p@db.example.com:5432/db")).toMatch(/Refusing/);
    expect(checkLocalDatabaseUrl("postgresql://u:p@postgres:5432/db")).toMatch(/Refusing/);
    expect(checkLocalDatabaseUrl("not a url")).toMatch(/not a valid URL/);
    expect(checkLocalDatabaseUrl(undefined)).toMatch(/not set/);
  });
});

describe("seed:demo flags for a hosted demo database", () => {
  const remote = "postgresql://u:p@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require";

  it("reads --reset and --remote-host, and needs a value for --remote-host", () => {
    expect(parseSeedArgs(["--yes", "--reset", "--remote-host", "db.example.com"])).toEqual({ days: 30, reset: true, remoteHost: "db.example.com" });
    expect(parseSeedArgs(["--yes", "--remote-host", " "])).toHaveProperty("error");
    expect(parseSeedArgs(["--yes", "--remote-host"])).toHaveProperty("error");
    // --reset and --remote-host don't replace --yes.
    expect(parseSeedArgs(["--reset", "--remote-host", "db.example.com"])).toHaveProperty("error");
  });

  it("without --remote-host, still refuses any database that isn't on localhost", () => {
    expect(checkDatabaseTarget(remote, undefined)).toMatch(/Refusing/);
    expect(checkDatabaseTarget("postgresql://u:p@localhost:5432/db", undefined)).toBeNull();
  });

  it("with --remote-host, allows only the exact host in DATABASE_URL", () => {
    expect(checkDatabaseTarget(remote, "aws-0-eu-west-1.pooler.supabase.com")).toBeNull();
    expect(checkDatabaseTarget(remote, "AWS-0-EU-WEST-1.pooler.supabase.com")).toBeNull();
    expect(checkDatabaseTarget(remote, "aws-0-us-east-1.pooler.supabase.com")).toMatch(/does not match/);
    expect(checkDatabaseTarget(remote, "supabase.com")).toMatch(/does not match/);
  });

  it("with --remote-host, refuses localhost, a missing URL or a bad URL", () => {
    expect(checkDatabaseTarget("postgresql://u:p@localhost:5432/db", "localhost")).toMatch(/isn't on localhost/);
    expect(checkDatabaseTarget(undefined, "db.example.com")).toMatch(/not set/);
    expect(checkDatabaseTarget("nope", "db.example.com")).toMatch(/not a valid URL/);
  });

  it("never prints the password from DATABASE_URL", () => {
    const withSecret = "postgresql://user:hunter2-secret@db.example.com:5432/db";
    for (const remoteHost of [undefined, "other.example.com"]) expect(checkDatabaseTarget(withSecret, remoteHost)).not.toMatch(/hunter2/);
  });

  it("without --reset, only writes into an empty database", () => {
    expect(checkExistingKeys([], false)).toBeNull();
    expect(checkExistingKeys(["relay-app"], false)).toMatch(/already has keys/);
  });

  it("with --reset, replaces only a database that holds nothing but the demo keys", () => {
    expect(checkExistingKeys([], true)).toBeNull();
    expect(checkExistingKeys(["relay-app", "ask-prod", "test-key"], true)).toBeNull();
    expect(checkExistingKeys(["ask-prod"], true)).toBeNull();
    expect(checkExistingKeys(["relay-app", "ask-prod", "test-key", "my-real-app"], true)).toMatch(/1 other key\. Nothing was deleted/);
    // A real key that happens to share a demo name shows up as a second copy.
    expect(checkExistingKeys(["relay-app", "relay-app"], true)).toMatch(/1 other key/);
  });

  it("continues only when the exact host name is typed", async () => {
    const host = "aws-0-eu-west-1.pooler.supabase.com";
    const answer = (text: string) => async () => text;
    expect(await confirmRemoteHost(host, false, answer(host))).toBe(true);
    expect(await confirmRemoteHost(host, false, answer(`  ${host}\n`))).toBe(true);
    for (const wrong of ["", "y", "yes", "supabase.com", host.toUpperCase()]) {
      expect(await confirmRemoteHost(host, false, answer(wrong))).toBe(false);
    }
  });

  it("says what it is about to do in the prompt", async () => {
    const asked: string[] = [];
    const ask = async (question: string) => (asked.push(question), "");
    await confirmRemoteHost("db.example.com", false, ask);
    await confirmRemoteHost("db.example.com", true, ask);
    expect(asked[0]).toMatch(/write demo data into the database on db\.example\.com/);
    expect(asked[1]).toMatch(/DELETE the demo data in the database on db\.example\.com/);
  });
});
