import { describe, expect, it } from "vitest";
import { sha256Hex, stableHash, stableStringify } from "../src/lib/stableHash.js";

describe("stableStringify", () => {
  it("sorts object keys at every level", () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}');
  });

  it("keeps array order and drops undefined fields like JSON does", () => {
    expect(stableStringify({ list: [2, 1], gone: undefined })).toBe('{"list":[2,1]}');
    expect(stableStringify([undefined, null])).toBe("[null,null]");
  });
});

describe("stableHash", () => {
  it("is the same for the same data in a different key order", () => {
    expect(stableHash({ model: "x", temperature: 0 })).toBe(stableHash({ temperature: 0, model: "x" }));
  });

  it("changes when any value changes", () => {
    expect(stableHash({ model: "x", temperature: 0 })).not.toBe(stableHash({ model: "x", temperature: 1 }));
  });

  it("sha256Hex returns 64 hex characters", () => {
    expect(sha256Hex("hello")).toBe("2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
  });
});
