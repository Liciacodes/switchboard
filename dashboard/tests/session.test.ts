import { describe, expect, it } from "vitest";
import { authSettings, createSession, isValidSession, passwordMatches, SESSION_TTL_MS } from "@/lib/session";

const settings = { password: "correct horse battery", secret: "s".repeat(40) };
const NOW = Date.UTC(2026, 11, 10, 12);

describe("authSettings", () => {
  it("is on when both values are long enough", () => {
    expect(authSettings({ DASHBOARD_PASSWORD: settings.password, DASHBOARD_SESSION_SECRET: settings.secret })).toEqual(settings);
  });

  it.each([
    ["missing password", { DASHBOARD_SESSION_SECRET: "s".repeat(40) }],
    ["missing secret", { DASHBOARD_PASSWORD: "correct horse battery" }],
    ["short password", { DASHBOARD_PASSWORD: "short", DASHBOARD_SESSION_SECRET: "s".repeat(40) }],
    ["short secret", { DASHBOARD_PASSWORD: "correct horse battery", DASHBOARD_SESSION_SECRET: "s".repeat(31) }],
    ["only spaces", { DASHBOARD_PASSWORD: " ".repeat(20), DASHBOARD_SESSION_SECRET: "s".repeat(40) }],
  ])("is off with a %s", (_, env) => {
    expect(authSettings(env)).toBeNull();
  });
});

describe("passwordMatches", () => {
  it("accepts only the exact password", () => {
    expect(passwordMatches("correct horse battery", "correct horse battery")).toBe(true);
    expect(passwordMatches("correct horse batter", "correct horse battery")).toBe(false);
    expect(passwordMatches("", "correct horse battery")).toBe(false);
    expect(passwordMatches("Correct horse battery", "correct horse battery")).toBe(false);
  });
});

describe("sessions", () => {
  const { value, expires } = createSession(settings, NOW);

  it("accepts a fresh session until it expires", () => {
    expect(expires.getTime()).toBe(NOW + SESSION_TTL_MS);
    expect(isValidSession(value, settings, NOW)).toBe(true);
    expect(isValidSession(value, settings, NOW + SESSION_TTL_MS - 1)).toBe(true);
    expect(isValidSession(value, settings, NOW + SESSION_TTL_MS)).toBe(false);
  });

  it("rejects a changed signature", () => {
    const last = value.at(-1) === "A" ? "B" : "A";
    expect(isValidSession(value.slice(0, -1) + last, settings, NOW)).toBe(false);
  });

  it("rejects a moved expiry (the signature covers it)", () => {
    const [, , sig] = value.split(".");
    expect(isValidSession(`v1.${NOW + SESSION_TTL_MS - 1}.${sig}`, settings, NOW)).toBe(false);
  });

  it("rejects an expiry further ahead than a session lasts, even if signed", () => {
    const fromTheFuture = createSession(settings, NOW + 60_000).value;
    expect(isValidSession(fromTheFuture, settings, NOW)).toBe(false);
  });

  it("is ended by changing the secret or the password", () => {
    expect(isValidSession(value, { ...settings, secret: "t".repeat(40) }, NOW)).toBe(false);
    expect(isValidSession(value, { ...settings, password: "a different password" }, NOW)).toBe(false);
  });

  it.each([undefined, "", "v1", "v1..", "garbage", `v2.${NOW + 1000}.${"a".repeat(43)}`, `v1.abc.${"a".repeat(43)}`, `v1.${NOW + 1000}.short`])(
    "rejects a malformed cookie: %s",
    (bad) => {
      expect(isValidSession(bad, settings, NOW)).toBe(false);
    },
  );

  it("rejects everything when login is off", () => {
    expect(isValidSession(value, null, NOW)).toBe(false);
  });
});
