import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config/env.js";

const base = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
  REDIS_URL: "redis://localhost:6379",
};

describe("loadConfig", () => {
  it("applies defaults when only the required URLs are set", () => {
    const config = loadConfig({ ...base });
    expect(config.port).toBe(3000);
    expect(config.trustProxy).toBe(false);
    expect(config.providers.order).toEqual(["groq", "gemini", "openrouter"]);
    expect(config.providers.timeoutMs).toBe(15_000);
    expect(config.rateLimit).toEqual({ perMinute: 60, perDay: 5_000 });
    expect(config.cache.ttlSeconds).toBe(3_600);
    expect(config.adminToken).toBeUndefined();
  });

  it("reads provider keys by name and treats empty ones as missing", () => {
    const config = loadConfig({ ...base, GROQ_API_KEY: "gk-test", GEMINI_API_KEY: "  " });
    expect(config.providers.apiKeys).toEqual({ groq: "gk-test", gemini: undefined, openrouter: undefined });
  });

  it("parses a custom provider order", () => {
    const config = loadConfig({ ...base, PROVIDER_ORDER: " Gemini , groq,," });
    expect(config.providers.order).toEqual(["gemini", "groq"]);
  });

  it("fails fast with the variable name, without printing the value", () => {
    expect(() => loadConfig({ ...base, DATABASE_URL: "not a url", PORT: "-1" })).toThrow(/DATABASE_URL[\s\S]*PORT|PORT[\s\S]*DATABASE_URL/);
    expect(() => loadConfig({ ...base, DATABASE_URL: "secret-ish" })).not.toThrow(/secret-ish/);
  });

  it("reads DATABASE_CA_CERT, treats an empty one as unset, and rejects one that isn't a certificate without printing it", () => {
    const pem = "-----BEGIN CERTIFICATE-----\nMIIBfake\n-----END CERTIFICATE-----";
    expect(loadConfig({ ...base }).databaseCaCert).toBeUndefined();
    expect(loadConfig({ ...base, DATABASE_CA_CERT: "  " }).databaseCaCert).toBeUndefined();
    expect(loadConfig({ ...base, DATABASE_CA_CERT: `${pem}\n` }).databaseCaCert).toBe(pem);
    expect(() => loadConfig({ ...base, DATABASE_CA_CERT: "not-a-cert-value" })).toThrow(/DATABASE_CA_CERT/);
    expect(() => loadConfig({ ...base, DATABASE_CA_CERT: "not-a-cert-value" })).not.toThrow(/not-a-cert-value/);
  });

  it("reads ADMIN_TOKEN, treats an empty one as off, and rejects a short one without printing it", () => {
    const token = "a".repeat(32);
    expect(loadConfig({ ...base, ADMIN_TOKEN: token }).adminToken).toBe(token);
    expect(loadConfig({ ...base, ADMIN_TOKEN: "  " }).adminToken).toBeUndefined();
    expect(() => loadConfig({ ...base, ADMIN_TOKEN: "too-short-token" })).toThrow(/ADMIN_TOKEN/);
    expect(() => loadConfig({ ...base, ADMIN_TOKEN: "too-short-token" })).not.toThrow(/too-short-token/);
  });
});
