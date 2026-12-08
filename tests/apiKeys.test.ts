import { describe, expect, it } from "vitest";
import { displayPrefix, generateApiKey, hashApiKey, looksLikeApiKey } from "../src/lib/apiKeys.js";

describe("API keys", () => {
  it("generates sb_ + 43 base64url characters (32 random bytes)", () => {
    const { key } = generateApiKey();
    expect(key).toMatch(/^sb_[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(key.slice(3), "base64url")).toHaveLength(32);
  });

  it("returns the SHA-256 hash and a 12-character prefix, not the key", () => {
    const { key, hash, prefix } = generateApiKey();
    expect(hash).toBe(hashApiKey(key));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(prefix).toBe(key.slice(0, 12));
    expect(prefix.startsWith("sb_")).toBe(true);
    expect(displayPrefix(key)).toBe(prefix);
  });

  it("never generates the same key twice", () => {
    const keys = new Set(Array.from({ length: 1_000 }, () => generateApiKey().key));
    expect(keys.size).toBe(1_000);
  });

  it("recognises the key format", () => {
    expect(looksLikeApiKey(generateApiKey().key)).toBe(true);
    expect(looksLikeApiKey("sb_short")).toBe(false);
    expect(looksLikeApiKey(`sk_${"a".repeat(43)}`)).toBe(false);
    expect(looksLikeApiKey(`sb_${"a".repeat(42)}!`)).toBe(false);
  });
});
