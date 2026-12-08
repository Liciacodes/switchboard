import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelAliases } from "../src/config/models.js";
import { ApiError } from "../src/lib/errors.js";
import type { ChatRequest, Provider } from "../src/providers/types.js";
import { Router, type Attempt } from "../src/services/router.js";
import { fakeProvider } from "./helpers/providers.js";

const aliases: ModelAliases = {
  default: { groq: "groq-big", gemini: "gemini-big", openrouter: "or-big" },
  fast: { groq: "groq-small", openrouter: "or-small" }, // no Gemini model for "fast"
};
const knownProviders = ["groq", "gemini", "openrouter"];

function makeRouter(providers: Provider[], timeoutMs = 1_000) {
  return new Router({ providers, aliases, knownProviders, timeoutMs });
}

const ask = (model: string): ChatRequest => ({ model, messages: [{ role: "user", content: "Hi" }] });

async function apiError(promise: Promise<unknown>): Promise<ApiError> {
  const err = await promise.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(ApiError);
  return err as ApiError;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Router.resolve", () => {
  it("maps an alias to each configured provider in order, with that provider's model", () => {
    const router = makeRouter([fakeProvider("groq"), fakeProvider("gemini"), fakeProvider("openrouter")]);
    expect(router.resolve("default").map((s) => [s.provider.name, s.model])).toEqual([
      ["groq", "groq-big"],
      ["gemini", "gemini-big"],
      ["openrouter", "or-big"],
    ]);
  });

  it("skips providers the alias has no model for", () => {
    const router = makeRouter([fakeProvider("groq"), fakeProvider("gemini"), fakeProvider("openrouter")]);
    expect(router.resolve("fast").map((s) => s.provider.name)).toEqual(["groq", "openrouter"]);
  });

  it("skips providers that are not configured (no API key)", () => {
    const router = makeRouter([fakeProvider("gemini")]);
    expect(router.resolve("default").map((s) => s.provider.name)).toEqual(["gemini"]);
  });

  it("pins provider/model, keeping slashes in the model name", () => {
    const router = makeRouter([fakeProvider("groq"), fakeProvider("openrouter")]);
    const steps = router.resolve("openrouter/meta-llama/llama-3.3-70b-instruct");
    expect(steps.map((s) => [s.provider.name, s.model])).toEqual([["openrouter", "meta-llama/llama-3.3-70b-instruct"]]);
  });

  it("404s for an unknown model, listing the aliases", () => {
    const router = makeRouter([fakeProvider("groq")]);
    expect(() => router.resolve("gpt-9")).toThrow(ApiError);
    try {
      router.resolve("gpt-9");
    } catch (err) {
      expect(err).toMatchObject({ status: 404, code: "model_not_found" });
      expect((err as Error).message).toMatch(/default, fast/);
    }
  });

  it("404s when pinning a known provider that is not configured", () => {
    const router = makeRouter([fakeProvider("groq")]);
    expect(() => router.resolve("gemini/gemini-big")).toThrow(/not configured/);
  });

  it("503s when no configured provider serves the alias", () => {
    const router = makeRouter([fakeProvider("gemini")]);
    expect(() => router.resolve("fast")).toThrow(expect.objectContaining({ status: 503, code: "no_provider_available" }));
  });
});

describe("Router.complete", () => {
  it("uses the first provider when it answers, and calls no other", async () => {
    const groq = fakeProvider("groq");
    const gemini = fakeProvider("gemini");
    const result = await makeRouter([groq, gemini]).complete(ask("default"));

    expect(result).toMatchObject({ provider: "groq", model: "groq-big" });
    expect(result.completion.choices[0]?.message.content).toBe("groq says hi");
    expect(gemini.chat).not.toHaveBeenCalled();
    expect(result.attempts).toHaveLength(1);
    expect(result.attempts[0]).toMatchObject({ ok: true, httpStatus: 200, promptTokens: 11, completionTokens: 7 });
  });

  it("sends the provider its own model name", async () => {
    const groq = fakeProvider("groq");
    await makeRouter([groq]).complete(ask("default"));
    expect(groq.chat.mock.calls[0]?.[1].model).toBe("groq-big");
  });

  it.each([
    ["HTTP 429", 429],
    ["HTTP 500", 500],
    ["HTTP 503", 503],
    ["HTTP 401 (our key is wrong)", 401],
    ["HTTP 403 (our key is not allowed)", 403],
    ["HTTP 404 (alias table names a missing model)", 404],
    ["a network error", "network" as const],
  ])("falls back to the next provider after %s", async (_label, behaviour) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await makeRouter([fakeProvider("groq", behaviour), fakeProvider("gemini")]).complete(ask("default"));
    expect(result.provider).toBe("gemini");
    expect(result.attempts.map((a) => [a.provider, a.ok])).toEqual([
      ["groq", false],
      ["gemini", true],
    ]);
  });

  it("falls back after a timeout, without waiting for the slow provider", async () => {
    const started = Date.now();
    const result = await makeRouter([fakeProvider("groq", "timeout"), fakeProvider("gemini")], 50).complete(ask("default"));
    expect(result.provider).toBe("gemini");
    expect(result.attempts[0]).toMatchObject({ provider: "groq", ok: false, httpStatus: null });
    expect(result.attempts[0]?.error).toMatch(/timeout/);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("enforces the timeout even if a provider ignores the abort signal", async () => {
    const stubborn: Provider = { name: "groq", chat: () => new Promise(() => {}) };
    const result = await makeRouter([stubborn, fakeProvider("gemini")], 50).complete(ask("default"));
    expect(result.provider).toBe("gemini");
  });

  it.each([400, 422])("stops on HTTP %i: passes the error on and tries no other provider", async (status) => {
    const gemini = fakeProvider("gemini");
    const err = await apiError(makeRouter([fakeProvider("groq", status), gemini]).complete(ask("default")));
    expect(err).toMatchObject({ status, code: "provider_rejected_request" });
    expect(err.message).toMatch(/groq rejected the request/);
    expect(gemini.chat).not.toHaveBeenCalled();
  });

  it("returns 502 listing every failure when all providers fail", async () => {
    const providers = [fakeProvider("groq", 503), fakeProvider("gemini", 429), fakeProvider("openrouter", "network")];
    const err = await apiError(makeRouter(providers).complete(ask("default")));
    expect(err).toMatchObject({ status: 502, code: "all_providers_failed" });
    expect(err.message).toMatch(/groq \(503[\s\S]*gemini \(429[\s\S]*openrouter \(network/);
  });

  it("reports every attempt, including failed ones, through onAttempt", async () => {
    const seen: Attempt[] = [];
    const providers = [fakeProvider("groq", 503), fakeProvider("gemini", 500), fakeProvider("openrouter")];
    await makeRouter(providers).complete(ask("default"), (a) => seen.push(a));
    expect(seen.map((a) => [a.provider, a.model, a.ok, a.httpStatus])).toEqual([
      ["groq", "groq-big", false, 503],
      ["gemini", "gemini-big", false, 500],
      ["openrouter", "or-big", true, 200],
    ]);
    expect(seen[0]?.error).toMatch(/503/);
    expect(seen.every((a) => a.latencyMs >= 0)).toBe(true);
  });

  it("reports attempts even when everything fails", async () => {
    const seen: Attempt[] = [];
    await makeRouter([fakeProvider("groq", 503), fakeProvider("gemini", 503)])
      .complete(ask("default"), (a) => seen.push(a))
      .catch(() => {});
    expect(seen).toHaveLength(2);
  });

  it("does not fall back for a pinned model", async () => {
    const gemini = fakeProvider("gemini");
    const err = await apiError(makeRouter([fakeProvider("groq", 503), gemini]).complete(ask("groq/some-model")));
    expect(err.status).toBe(502);
    expect(gemini.chat).not.toHaveBeenCalled();
  });

  it("logs 401, 403 and 404 as errors naming the provider", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const status of [401, 403, 404]) {
      await makeRouter([fakeProvider("groq", status), fakeProvider("gemini")]).complete(ask("default"));
    }
    const lines = errors.mock.calls.map((c) => JSON.parse(String(c[0])));
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line).toMatchObject({ level: "error", provider: "groq" });
      expect(line.msg).toMatch(/groq/);
    }
    expect(lines[0].msg).toMatch(/GROQ_API_KEY/);
    expect(lines[2].msg).toMatch(/models\.ts/);
  });
});
