import { createHash } from "node:crypto";

/**
 * SHA-256 of a string, as 64 hex characters. Used for API key hashes and cache keys.
 */
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * Like JSON.stringify, but object keys are always sorted. So
 * {a:1,b:2} and {b:2,a:1} give the same text, and the same hash.
 * Array order is kept (message order matters). Undefined fields are
 * dropped, the same as JSON.stringify does.
 */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    // Primitives: let JSON decide (strings get quotes, NaN becomes null, ...).
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? "null" : stableStringify(item))).join(",")}]`;
  }
  const entries = Object.keys(value)
    .sort()
    .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`);
  return `{${entries.join(",")}}`;
}

/** Hash of any JSON-like value, the same regardless of key order. */
export function stableHash(value: unknown): string {
  return sha256Hex(stableStringify(value));
}
