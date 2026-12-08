import { describe, expect, it, vi } from "vitest";
import { createGemini } from "../src/providers/gemini.js";
import { createGroq } from "../src/providers/groq.js";
import { createOpenAICompatibleProvider, errorMessageFrom } from "../src/providers/openaiCompatible.js";
import { createOpenRouter } from "../src/providers/openrouter.js";
import { ProviderError, type ChatRequest } from "../src/providers/types.js";

// No test here touches the network: every provider gets a fake fetch.

const request: ChatRequest = { model: "default", messages: [{ role: "user", content: "Hi" }], temperature: 0.2, stream: false };

const okBody = {
  id: "chatcmpl-123",
  object: "chat.completion",
  created: 1_765_000_000,
  model: "openai/gpt-oss-120b",
  choices: [{ index: 0, message: { role: "assistant", content: "Hello!" }, finish_reason: "stop" }],
  usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
};

function fakeFetch(status: number, body: unknown) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(text, { status }));
}

function provider(fetchImpl: typeof fetch) {
  return createOpenAICompatibleProvider({ name: "test", baseUrl: "https://example.test/v1/", apiKey: "secret-key", fetch: fetchImpl });
}

const call = (p: ReturnType<typeof provider>, signal = new AbortController().signal) =>
  p.chat(request, { model: "provider-model", signal });

async function providerError(promise: Promise<unknown>): Promise<ProviderError> {
  const err = await promise.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(ProviderError);
  return err as ProviderError;
}

describe("OpenAI-compatible provider", () => {
  it("posts to <baseUrl>/chat/completions with the key, the provider's model and no stream flag", async () => {
    const fetchImpl = fakeFetch(200, okBody);
    await call(provider(fetchImpl));

    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://example.test/v1/chat/completions");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer secret-key");
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({ model: "provider-model", messages: request.messages, temperature: 0.2 });
  });

  it("returns the completion in OpenAI format", async () => {
    expect(await call(provider(fakeFetch(200, okBody)))).toEqual(okBody);
  });

  it("fills in fields a provider leaves out", async () => {
    const sparse = { choices: [{ message: { content: "Hi" } }], usage: { prompt_tokens: 3, completion_tokens: 4 } };
    const result = await call(provider(fakeFetch(200, sparse)));
    expect(result).toMatchObject({
      object: "chat.completion",
      model: "provider-model",
      choices: [{ index: 0, message: { role: "assistant", content: "Hi" }, finish_reason: null }],
      usage: { prompt_tokens: 3, completion_tokens: 4, total_tokens: 7 },
    });
    expect(result.id).toMatch(/^chatcmpl-/);
    expect(typeof result.created).toBe("number");
  });

  it("keeps extra message fields such as tool_calls", async () => {
    const toolCalls = [{ id: "call_1", type: "function", function: { name: "f", arguments: "{}" } }];
    const body = { ...okBody, choices: [{ index: 0, message: { role: "assistant", content: null, tool_calls: toolCalls }, finish_reason: "tool_calls" }] };
    const result = await call(provider(fakeFetch(200, body)));
    expect(result.choices[0]?.message.tool_calls).toEqual(toolCalls);
  });

  it.each([401, 403, 404, 408, 429, 500, 502, 503])("HTTP %i is a retryable error with the provider's message", async (status) => {
    const err = await providerError(call(provider(fakeFetch(status, { error: { message: `boom ${status}` } }))));
    expect(err).toMatchObject({ kind: "http", status, provider: "test", message: `boom ${status}` });
    expect(err.retryable).toBe(true);
  });

  it.each([400, 422])("HTTP %i is NOT retryable (the request itself is bad)", async (status) => {
    const err = await providerError(call(provider(fakeFetch(status, { error: { message: "bad param" } }))));
    expect(err).toMatchObject({ status, message: "bad param" });
    expect(err.retryable).toBe(false);
  });

  it("reads Gemini's array-style error body", async () => {
    const err = await providerError(call(provider(fakeFetch(429, [{ error: { code: 429, message: "quota exceeded" } }]))));
    expect(err.message).toBe("quota exceeded");
  });

  it("uses the status when the error body is empty", async () => {
    const err = await providerError(call(provider(fakeFetch(503, ""))));
    expect(err.message).toBe("HTTP 503");
  });

  it("treats a 200 that is not a chat completion as a retryable bad response", async () => {
    const notJson = await providerError(call(provider(fakeFetch(200, "<html>oops</html>"))));
    expect(notJson).toMatchObject({ kind: "bad_response" });
    expect(notJson.retryable).toBe(true);

    const noChoices = await providerError(call(provider(fakeFetch(200, { id: "x", choices: [] }))));
    expect(noChoices).toMatchObject({ kind: "bad_response" });
  });

  it("reports a network failure as retryable", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const err = await providerError(call(provider(failing)));
    expect(err).toMatchObject({ kind: "network", status: null });
    expect(err.retryable).toBe(true);
  });

  it("reports an aborted call as a timeout", async () => {
    const controller = new AbortController();
    const hanging = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))),
    );
    const pending = call(provider(hanging), controller.signal);
    controller.abort();
    const err = await providerError(pending);
    expect(err).toMatchObject({ kind: "timeout" });
  });
});

describe("errorMessageFrom", () => {
  it("handles the common error shapes", () => {
    expect(errorMessageFrom('{"error":{"message":"m1"}}')).toBe("m1");
    expect(errorMessageFrom('[{"error":{"message":"m2"}}]')).toBe("m2");
    expect(errorMessageFrom('{"error":"m3"}')).toBe("m3");
    expect(errorMessageFrom('{"message":"m4"}')).toBe("m4");
    expect(errorMessageFrom("plain text")).toBe("plain text");
    expect(errorMessageFrom("")).toBeNull();
  });
});

describe("provider files", () => {
  it.each([
    ["groq", createGroq, "https://api.groq.com/openai/v1/chat/completions"],
    ["gemini", createGemini, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"],
    ["openrouter", createOpenRouter, "https://openrouter.ai/api/v1/chat/completions"],
  ])("%s calls its documented OpenAI-compatible URL", async (name, factory, expectedUrl) => {
    const fetchImpl = fakeFetch(200, okBody);
    const p = factory({ apiKey: "k", fetch: fetchImpl });
    expect(p.name).toBe(name);
    await p.chat(request, { model: "m", signal: new AbortController().signal });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(expectedUrl);
  });
});
