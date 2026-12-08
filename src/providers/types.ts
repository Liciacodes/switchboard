import { z } from "zod";

/**
 * Shared shapes for talking to AI providers.
 *
 * Requests and responses use OpenAI's chat completions format everywhere:
 * callers send it to us, and we turn each provider's answer back into it.
 */

// ---------- The request (what callers send to POST /v1/chat/completions) ----------

const ContentPart = z.looseObject({ type: z.string() });

// looseObject keeps fields we don't list (e.g. tool_calls, tool_call_id, name) so they reach the provider.
const Message = z.looseObject({
  role: z.enum(["system", "developer", "user", "assistant", "tool"]),
  content: z.union([z.string(), z.array(ContentPart), z.null()]).optional(),
});

/** The OpenAI parameters we accept. Unknown top-level fields are dropped. */
export const ChatRequestSchema = z.object({
  model: z.string().trim().min(1, "model is required"),
  messages: z.array(Message).min(1, "messages must contain at least one message"),
  temperature: z.number().min(0).max(2).optional(),
  top_p: z.number().min(0).max(1).optional(),
  max_tokens: z.number().int().positive().optional(),
  max_completion_tokens: z.number().int().positive().optional(),
  n: z.number().int().positive().optional(),
  stop: z.union([z.string(), z.array(z.string())]).optional(),
  presence_penalty: z.number().min(-2).max(2).optional(),
  frequency_penalty: z.number().min(-2).max(2).optional(),
  seed: z.number().int().optional(),
  user: z.string().optional(),
  response_format: z.looseObject({ type: z.string() }).optional(),
  tools: z.array(z.looseObject({ type: z.string() })).optional(),
  tool_choice: z.union([z.string(), z.looseObject({})]).optional(),
  parallel_tool_calls: z.boolean().optional(),
  stream: z.boolean().optional(),
});

export type ChatRequest = z.infer<typeof ChatRequestSchema>;

// ---------- The response (what we send back) ----------

export interface ChatCompletion {
  id: string;
  object: "chat.completion";
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: { role: string; content: string | null; [extra: string]: unknown };
    finish_reason: string | null;
    [extra: string]: unknown;
  }>;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  system_fingerprint?: string;
}

// ---------- The provider interface ----------

export interface ProviderCallOptions {
  /** The provider's own model name, e.g. "openai/gpt-oss-120b" on Groq. */
  model: string;
  /** Aborted when the provider takes longer than the timeout. */
  signal: AbortSignal;
}

/** Every provider (Groq, Gemini, OpenRouter, and any added later) looks like this to the rest of the app. */
export interface Provider {
  readonly name: string;
  chat(request: ChatRequest, options: ProviderCallOptions): Promise<ChatCompletion>;
}

/** How each provider file builds its provider. `fetch` can be swapped in tests. */
export type ProviderFactory = (options: { apiKey: string; fetch?: typeof fetch }) => Provider;

// ---------- Errors ----------

export type ProviderErrorKind = "timeout" | "network" | "http" | "bad_response";

/**
 * Should we try the next provider after this HTTP status?
 * Yes for everything except 400 and 422: those mean the caller's request is
 * invalid, so another provider would reject it too.
 * (401/403 = our key for that provider is wrong; 404 = our alias table names
 * a model that provider doesn't have; 429/5xx = provider busy or down.)
 */
export function isRetryableStatus(status: number): boolean {
  return status !== 400 && status !== 422;
}

export class ProviderError extends Error {
  constructor(
    readonly provider: string,
    message: string,
    readonly kind: ProviderErrorKind,
    /** HTTP status from the provider, or null when there was no response (timeout, network). */
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "ProviderError";
  }

  get retryable(): boolean {
    return this.kind !== "http" || this.status === null || isRetryableStatus(this.status);
  }

  /** Short form for logs and the "all providers failed" message, e.g. "503 Service Unavailable" or "timeout". */
  get summary(): string {
    return this.status === null ? `${this.kind}: ${this.message}` : `${this.status}: ${this.message}`;
  }
}
