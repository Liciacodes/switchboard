import { randomBytes } from "node:crypto";
import { sha256Hex } from "./stableHash.js";

/**
 * Switchboard API keys look like:  sb_<43 characters of base64url>
 * The 43 characters are 32 random bytes (256 bits), far too many to guess.
 *
 * We store only:
 *  - the SHA-256 hash, to recognise the key when it comes back, and
 *  - the first 12 characters ("sb_" + 9), so you can tell keys apart in a list.
 * The full key is shown once, when it is created, and never again.
 */

export const KEY_PREFIX = "sb_";
export const DISPLAY_PREFIX_LENGTH = 12;
const KEY_PATTERN = /^sb_[A-Za-z0-9_-]{43}$/;

export interface GeneratedApiKey {
  /** The full key. Give it to the app, then forget it. */
  key: string;
  hash: string;
  prefix: string;
}

export function generateApiKey(): GeneratedApiKey {
  const key = KEY_PREFIX + randomBytes(32).toString("base64url");
  return { key, hash: hashApiKey(key), prefix: displayPrefix(key) };
}

export function hashApiKey(key: string): string {
  return sha256Hex(key);
}

export function displayPrefix(key: string): string {
  return key.slice(0, DISPLAY_PREFIX_LENGTH);
}

/** Cheap format check, so obvious junk is rejected without a database lookup. */
export function looksLikeApiKey(value: string): boolean {
  return KEY_PATTERN.test(value);
}
