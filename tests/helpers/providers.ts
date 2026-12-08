import { vi } from "vitest";
import { ProviderError, type ChatCompletion, type Provider, type ProviderCallOptions } from "../../src/providers/types.js";

/** A finished completion, as a provider would return it. */
export function completion(content: string, model = "fake-model"): ChatCompletion {
  return {
    id: "chatcmpl-fake",
    object: "chat.completion",
    created: 1_765_000_000,
    model,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
  };
}

type Behaviour = "ok" | number | "timeout" | "network";

/**
 * A fake provider that never touches the network. Its behaviour says what it does:
 *   "ok"      -> answers "<name> says hi"
 *   429, 503  -> fails with that HTTP status
 *   "timeout" -> never answers (until aborted)
 *   "network" -> fails like a dropped connection
 */
export function fakeProvider(name: string, behaviour: Behaviour = "ok") {
  const chat = vi.fn(async (_request: unknown, { model, signal }: ProviderCallOptions): Promise<ChatCompletion> => {
    if (behaviour === "ok") return completion(`${name} says hi`, model);
    if (behaviour === "network") throw new ProviderError(name, "network error: ECONNRESET", "network");
    if (behaviour === "timeout") {
      return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new ProviderError(name, "timed out", "timeout"))));
    }
    throw new ProviderError(name, `HTTP ${behaviour} from ${name}`, "http", behaviour);
  });
  const provider: Provider = { name, chat };
  return Object.assign(provider, { chat });
}
