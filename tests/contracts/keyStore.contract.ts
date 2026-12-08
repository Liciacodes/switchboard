import { beforeEach, describe, expect, it } from "vitest";
import type { KeyStore } from "../../src/stores/keyStore.js";

/**
 * Behaviour every KeyStore must have. Run against the in-memory store in unit
 * tests and against Postgres in integration tests, so both behave the same.
 */
export function keyStoreContract(name: string, makeStore: () => Promise<KeyStore> | KeyStore): void {
  describe(`KeyStore contract: ${name}`, () => {
    let store: KeyStore;
    let n = 0;
    const newKey = (overrides: { name?: string; rpmLimit?: number } = {}) => {
      n += 1;
      return { name: overrides.name ?? `app-${n}`, prefix: `sb_test${String(n).padStart(5, "0")}`, hash: `hash-${n}-${Date.now()}`, ...overrides };
    };
    const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

    beforeEach(async () => {
      store = await makeStore();
    });

    it("creates a key with defaults and never returns the hash", async () => {
      const key = await store.create(newKey({ name: "blog" }));
      expect(key).toMatchObject({ name: "blog", rpmLimit: null, rpdLimit: null, revokedAt: null, lastUsedAt: null });
      expect(key.createdAt).toBeInstanceOf(Date);
      expect(key).not.toHaveProperty("hash");
    });

    it("stores per-key limits", async () => {
      const key = await store.create({ ...newKey(), rpmLimit: 5, rpdLimit: 50 });
      expect(key).toMatchObject({ rpmLimit: 5, rpdLimit: 50 });
    });

    it("finds a key by hash, and returns null for an unknown hash", async () => {
      const input = newKey();
      const created = await store.create(input);
      expect((await store.findByHash(input.hash))?.id).toBe(created.id);
      expect(await store.findByHash("no-such-hash")).toBeNull();
    });

    it("rejects a duplicate hash", async () => {
      const input = newKey();
      await store.create(input);
      await expect(store.create({ ...newKey(), hash: input.hash })).rejects.toThrow();
    });

    it("lists keys newest first", async () => {
      const first = await store.create(newKey());
      await pause();
      const second = await store.create(newKey());
      const ids = (await store.list()).map((k) => k.id);
      expect(ids.indexOf(second.id)).toBeLessThan(ids.indexOf(first.id));
    });

    it("revokes by prefix or by id, and revoking twice keeps the first date", async () => {
      const a = await store.create(newKey());
      const b = await store.create(newKey());

      const revokedA = await store.revoke(a.prefix);
      expect(revokedA?.revokedAt).toBeInstanceOf(Date);

      const revokedB = await store.revoke(b.id);
      expect(revokedB?.revokedAt).toBeInstanceOf(Date);

      await pause();
      const again = await store.revoke(a.prefix);
      expect(again?.revokedAt?.getTime()).toBe(revokedA?.revokedAt?.getTime());
    });

    it("returns null when revoking a key that does not exist", async () => {
      expect(await store.revoke("sb_nope")).toBeNull();
      expect(await store.revoke("00000000-0000-0000-0000-000000000000")).toBeNull();
    });

    it("records last use", async () => {
      const input = newKey();
      const key = await store.create(input);
      await store.touch(key.id);
      expect((await store.findByHash(input.hash))?.lastUsedAt).toBeInstanceOf(Date);
    });
  });
}
