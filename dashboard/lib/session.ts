import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/*
 * The admin login, in plain functions (no Next.js), so it can be tested directly.
 *
 * There is one admin password (DASHBOARD_PASSWORD). Logging in sets a cookie:
 *
 *   v1.<expiry in ms>.<HMAC-SHA256 signature>
 *
 * The signature is made with DASHBOARD_SESSION_SECRET over the expiry and a
 * hash of the password. Without the secret nobody can make a valid cookie or
 * move its expiry, and changing either the secret or the password logs
 * everyone out. Nothing secret is in the cookie itself.
 *
 * Used only on the server: lib/auth.ts and the server actions import it.
 */

export const SESSION_COOKIE = "sb_session";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 12;
export const MIN_SECRET_LENGTH = 32;

export interface AuthSettings {
  password: string;
  secret: string;
}

/** The login settings, or null when login is off (either value missing or too short). */
export function authSettings(env: Record<string, string | undefined>): AuthSettings | null {
  const password = env.DASHBOARD_PASSWORD?.trim() ?? "";
  const secret = env.DASHBOARD_SESSION_SECRET?.trim() ?? "";
  if (password.length < MIN_PASSWORD_LENGTH || secret.length < MIN_SECRET_LENGTH) return null;
  return { password, secret };
}

const sha256 = (text: string) => createHash("sha256").update(text).digest();

/**
 * Both sides are hashed first, so they are always the same length and the
 * comparison takes the same time however much of the password is right.
 */
export function passwordMatches(given: string, expected: string): boolean {
  return timingSafeEqual(sha256(given), sha256(expected));
}

function signature(expires: number, settings: AuthSettings): string {
  return createHmac("sha256", settings.secret).update(`v1.${expires}.`).update(sha256(settings.password)).digest("base64url");
}

/** A new session cookie value and when it expires. */
export function createSession(settings: AuthSettings, now = Date.now()): { value: string; expires: Date } {
  const expires = now + SESSION_TTL_MS;
  return { value: `v1.${expires}.${signature(expires, settings)}`, expires: new Date(expires) };
}

/** True only for an unexpired cookie signed with these settings. */
export function isValidSession(value: string | undefined, settings: AuthSettings | null, now = Date.now()): boolean {
  if (!value || !settings) return false;
  // A SHA-256 signature is always 43 base64url characters.
  const match = /^v1\.(\d{1,15})\.([A-Za-z0-9_-]{43})$/.exec(value);
  if (!match) return false;
  const expires = Number(match[1]);
  // Expired, or further ahead than a real session could be.
  if (expires <= now || expires > now + SESSION_TTL_MS) return false;
  return timingSafeEqual(Buffer.from(match[2]!), Buffer.from(signature(expires, settings)));
}
