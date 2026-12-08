import { randomUUID } from "node:crypto";
import { z } from "zod";
import { ProviderError, type ChatCompletion, type ChatRequest, type Provider } from "./types.js";

/**
 * A provider for any API that speaks OpenAI's chat completions format.
 * Groq, Gemini (through its OpenAI-compatible endpoint) and OpenRouter all
 * do, so each of their files is just a name, a URL and this function.
 *
 * It sends the request, and turns every way a call can go wrong into a
 * ProviderError with a kind (timeout, network, http, bad_response) and the
 * HTTP status, which the router uses to decide whether to try the next provider.
 */

export interface OpenAICompatibleConfig {
  name: string;
  /** e.g. "https://api.groq.com/openai/v1" (no trailing slash needed). */
  baseUrl: string;
  apiKey: string;
  /** Extra headers some providers want. */
  headers?: Record<string, string>;
  /** Replaceable in tests so no real network call is ever made. */
  fetch?: typeof fetch;
}

// The minimum we need from a provider's reply; extra fields are kept.
const CompletionShape = z.looseObject({
  id: z.string().optional(),
  created: z.number().optional(),
  model: z.string().optional(),
  choices: z
    .array(
      z.looseObject({
        index: z.number().optional(),
        message: z.looseObject({ role: z.string().optional(), content: z.string().nullable().optional() }),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .min(1),
  usage: z
    .looseObject({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional(), total_tokens: z.number().optional() })
    .nullable()
    .optional(),
  system_fingerprint: z.string().nullable().optional(),
});

export function createOpenAICompatibleProvider(config: OpenAICompatibleConfig): Provider {
  const url = `${config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
  const doFetch = config.fetch ?? fetch;

  return {
    name: config.name,

    async chat(request: ChatRequest, { model, signal }): Promise<ChatCompletion> {
      // Use the provider's model name, and never stream (not supported yet).
      const { stream: _stream, ...rest } = request;
      const body = { ...rest, model };

      let status: number;
      let text: string;
      try {
        const res = await doFetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}`, ...config.headers },
          body: JSON.stringify(body),
          signal,
        });
        status = res.status;
        text = await res.text();
      } catch (err) {
        if (signal.aborted) throw new ProviderError(config.name, "timed out", "timeout");
        throw new ProviderError(config.name, `network error: ${err instanceof Error ? err.message : String(err)}`, "network");
      }

      if (status < 200 || status >= 300) {
        throw new ProviderError(config.name, errorMessageFrom(text) ?? `HTTP ${status}`, "http", status);
      }

      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new ProviderError(config.name, "reply was not JSON", "bad_response", status);
      }
      const parsed = CompletionShape.safeParse(json);
      if (!parsed.success) {
        throw new ProviderError(config.name, "reply was not a chat completion", "bad_response", status);
      }
      return normalize(parsed.data, model);
    },
  };
}

/** Fills in anything a provider left out, so callers always get a complete OpenAI-shaped answer. */
function normalize(data: z.infer<typeof CompletionShape>, requestedModel: string): ChatCompletion {
  const completion: ChatCompletion = {
    id: data.id ?? `chatcmpl-${randomUUID()}`,
    object: "chat.completion",
    created: data.created ?? Math.floor(Date.now() / 1000),
    model: data.model ?? requestedModel,
    choices: data.choices.map((choice, i) => ({
      ...choice,
      index: choice.index ?? i,
      message: { ...choice.message, role: choice.message.role ?? "assistant", content: choice.message.content ?? null },
      finish_reason: choice.finish_reason ?? null,
    })),
  };
  if (data.usage) {
    const prompt = data.usage.prompt_tokens ?? 0;
    const completionTokens = data.usage.completion_tokens ?? 0;
    completion.usage = {
      prompt_tokens: prompt,
      completion_tokens: completionTokens,
      total_tokens: data.usage.total_tokens ?? prompt + completionTokens,
    };
  }
  if (data.system_fingerprint) completion.system_fingerprint = data.system_fingerprint;
  return completion;
}

/**
 * Pulls a readable message out of an error body. Providers differ:
 *   OpenAI/Groq/OpenRouter: {"error": {"message": "..."}}
 *   Gemini sometimes:       [{"error": {"message": "..."}}]
 */
export function errorMessageFrom(text: string): string | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    const trimmed = text.trim();
    return trimmed ? trimmed.slice(0, 300) : null;
  }
  const first = Array.isArray(json) ? json[0] : json;
  if (first && typeof first === "object") {
    const error = (first as { error?: unknown }).error;
    if (typeof error === "string") return error;
    if (error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string") {
      return (error as { message: string }).message;
    }
    if (typeof (first as { message?: unknown }).message === "string") return (first as { message: string }).message;
  }
  return null;
}
