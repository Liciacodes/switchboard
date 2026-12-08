import { afterEach, describe, expect, it, vi } from "vitest";
import { modelAliases } from "../src/config/models.js";
import { buildProviders, providerFactories } from "../src/providers/registry.js";
import { fakeProvider } from "./helpers/providers.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("buildProviders", () => {
  it("builds providers in PROVIDER_ORDER", () => {
    const providers = buildProviders({
      order: ["openrouter", "groq", "gemini"],
      timeoutMs: 1000,
      apiKeys: { openrouter: "k1", groq: "k2", gemini: "k3" },
    });
    expect(providers.map((p) => p.name)).toEqual(["openrouter", "groq", "gemini"]);
  });

  it("skips providers without an API key and warns about each", () => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    const providers = buildProviders({ order: ["groq", "gemini", "openrouter"], timeoutMs: 1000, apiKeys: { gemini: "k" } });
    expect(providers.map((p) => p.name)).toEqual(["gemini"]);
    const messages = warn.mock.calls.map((c) => JSON.parse(String(c[0])));
    expect(messages.map((m) => m.envVar)).toEqual(["GROQ_API_KEY", "OPENROUTER_API_KEY"]);
  });

  it("stops startup on an unknown provider name", () => {
    expect(() => buildProviders({ order: ["groq", "grok"], timeoutMs: 1000, apiKeys: { groq: "k", grok: "k" } })).toThrow(
      /Unknown provider "grok"/,
    );
  });

  it("adding a provider is one factory entry", () => {
    const factories = { ...providerFactories, mistral: () => fakeProvider("mistral") };
    const providers = buildProviders({ order: ["mistral"], timeoutMs: 1000, apiKeys: { mistral: "k" } }, factories);
    expect(providers.map((p) => p.name)).toEqual(["mistral"]);
  });
});

describe("alias table", () => {
  it("only names providers that exist in the registry", () => {
    for (const [alias, byProvider] of Object.entries(modelAliases)) {
      for (const provider of Object.keys(byProvider)) {
        expect(Object.keys(providerFactories), `alias "${alias}" names unknown provider "${provider}"`).toContain(provider);
      }
    }
  });

  it("has a default alias", () => {
    expect(modelAliases).toHaveProperty("default");
  });
});
