import { beforeEach, describe, expect, it } from "vitest";
import { runKeys } from "../scripts/keys.js";
import { hashApiKey } from "../src/lib/apiKeys.js";
import { MemoryKeyStore } from "../src/stores/keyStore.js";

describe("keys script", () => {
  let store: MemoryKeyStore;
  let output: string[];
  const print = (line: string) => output.push(line);
  const run = (...argv: string[]) => runKeys(argv, store, print);

  beforeEach(() => {
    store = new MemoryKeyStore();
    output = [];
  });

  it("create prints the full key once and stores only its hash and prefix", async () => {
    expect(await run("create", "--name", "blog")).toBe(0);

    const printedKey = output.join("\n").match(/sb_[A-Za-z0-9_-]{43}/)?.[0];
    expect(printedKey).toBeDefined();

    const stored = await store.findByHash(hashApiKey(printedKey!));
    expect(stored).toMatchObject({ name: "blog", prefix: printedKey!.slice(0, 12) });
    expect(JSON.stringify(stored)).not.toContain(printedKey!);
  });

  it("create without --rpm/--rpd leaves the limits to the defaults", async () => {
    await run("create", "--name", "plain");
    expect((await store.list())[0]).toMatchObject({ rpmLimit: null, rpdLimit: null });
    expect(output.join("\n")).toContain("Limits: default/min, default/day");
  });

  it("create stores --rpm and --rpd as the key's own limits", async () => {
    expect(await run("create", "--name", "batch", "--rpm", "10", "--rpd", "1000")).toBe(0);
    expect((await store.list())[0]).toMatchObject({ rpmLimit: 10, rpdLimit: 1000 });
    expect(output.join("\n")).toContain("Limits: 10/min, 1000/day");
  });

  it("create accepts just one of the two limits", async () => {
    await run("create", "--name", "daily-only", "--rpd", "50");
    expect((await store.list())[0]).toMatchObject({ rpmLimit: null, rpdLimit: 50 });
  });

  it.each([["0"], ["-5"], ["1.5"], ["ten"], [""]])("create rejects --rpm %j and creates nothing", async (bad) => {
    expect(await run("create", "--name", "x", "--rpm", bad)).toBe(1);
    expect(output.join("\n")).toMatch(/whole numbers greater than 0/);
    expect(await store.list()).toHaveLength(0);
  });

  it("create rejects an unknown flag without crashing", async () => {
    expect(await run("create", "--name", "x", "--rpmm", "5")).toBe(1);
    expect(output.join("\n")).toMatch(/Usage:/);
    expect(await store.list()).toHaveLength(0);
  });

  it("list shows each key's limits", async () => {
    await run("create", "--name", "batch", "--rpm", "10");
    output = [];
    await run("list");
    expect(output.join("\n")).toContain("limits=10/min, default/day");
  });

  it("create requires --name", async () => {
    expect(await run("create")).toBe(1);
    expect(output.join("\n")).toMatch(/--name is required/);
  });

  it("list shows prefixes and status but never a full key", async () => {
    await run("create", "--name", "one");
    const fullKey = output.join("\n").match(/sb_[A-Za-z0-9_-]{43}/)![0];
    output = [];

    expect(await run("list")).toBe(0);
    const text = output.join("\n");
    expect(text).toContain("one");
    expect(text).toContain("[active]");
    expect(text).toContain(fullKey.slice(0, 12));
    expect(text).not.toContain(fullKey);
  });

  it("list says so when there are no keys", async () => {
    await run("list");
    expect(output.join("\n")).toMatch(/No keys yet/);
  });

  it("revoke by prefix marks the key revoked", async () => {
    await run("create", "--name", "old-app");
    const [key] = await store.list();

    expect(await run("revoke", key!.prefix)).toBe(0);
    expect(output.at(-1)).toMatch(/Revoked key "old-app"/);
    expect((await store.list())[0]?.revokedAt).toBeInstanceOf(Date);
  });

  it("revoke fails clearly for an unknown key", async () => {
    expect(await run("revoke", "sb_doesnotexist")).toBe(1);
    expect(output.at(-1)).toMatch(/no key with id or prefix/);
  });

  it("prints usage for an unknown command", async () => {
    expect(await run("frobnicate")).toBe(1);
    expect(output.join("\n")).toMatch(/Usage:/);
  });
});
