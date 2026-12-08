import type { ModelAliases } from "../config/models.js";
import { allProvidersFailed, modelNotFound, noProviderAvailable, providerRejected } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { ProviderError, type ChatCompletion, type ChatRequest, type Provider } from "../providers/types.js";

/**
 * Decides which providers to try for a request, then tries them in order
 * until one answers.
 *
 *  - "default" (an alias): every configured provider in PROVIDER_ORDER that
 *    has a model for it in the alias table, e.g. Groq, then Gemini, then OpenRouter.
 *  - "groq/openai/gpt-oss-120b" (a pin): only Groq, with that model, no fallback.
 *
 * Each attempt gets its own timeout. After a timeout, network error, bad
 * reply, or any HTTP error except 400/422, it moves to the next provider.
 * A 400/422 is the caller's mistake, so it stops and passes the error on.
 */

export interface RouteStep {
  provider: Provider;
  model: string;
}

/** What happened on one attempt; the chat route writes one usage row per attempt. */
export interface Attempt {
  provider: string;
  model: string;
  latencyMs: number;
  ok: boolean;
  httpStatus: number | null;
  error: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
}

export interface RouterResult {
  completion: ChatCompletion;
  provider: string;
  model: string;
  attempts: Attempt[];
}

export interface RouterOptions {
  /** Configured providers (with API keys), in PROVIDER_ORDER. */
  providers: Provider[];
  aliases: ModelAliases;
  /** Every provider name Switchboard knows, configured or not (for clear pin errors). */
  knownProviders: string[];
  timeoutMs: number;
  /** Clock for measuring latency, replaceable in tests. */
  now?: () => number;
}

export class Router {
  private readonly now: () => number;

  constructor(private readonly options: RouterOptions) {
    this.now = options.now ?? (() => performance.now());
  }

  /** Turns the requested model name into the list of (provider, model) to try. */
  resolve(requested: string): RouteStep[] {
    const { providers, aliases, knownProviders } = this.options;

    const alias = aliases[requested];
    if (alias) {
      const steps = providers.flatMap((provider) => {
        const model = alias[provider.name];
        return model ? [{ provider, model }] : [];
      });
      if (steps.length === 0) {
        throw noProviderAvailable(`No configured provider serves model "${requested}". Check the provider API keys.`);
      }
      return steps;
    }

    // "provider/model": everything before the first "/" is the provider.
    const slash = requested.indexOf("/");
    const providerName = slash > 0 ? requested.slice(0, slash) : "";
    const model = slash > 0 ? requested.slice(slash + 1) : "";
    if (providerName && model && knownProviders.includes(providerName)) {
      const provider = providers.find((p) => p.name === providerName);
      if (!provider) throw modelNotFound(`Provider "${providerName}" is not configured on this server.`);
      return [{ provider, model }];
    }

    throw modelNotFound(
      `Unknown model "${requested}". Use an alias (${Object.keys(aliases).join(", ")}) or pin a provider as "<provider>/<model>".`,
    );
  }

  /**
   * Tries each step until one succeeds. `onAttempt` is called after every
   * attempt, successful or not, so failed fallbacks get logged too.
   */
  async complete(request: ChatRequest, onAttempt: (attempt: Attempt) => void = () => {}): Promise<RouterResult> {
    const steps = this.resolve(request.model);
    const attempts: Attempt[] = [];
    const failures: string[] = [];

    for (const { provider, model } of steps) {
      const started = this.now();
      try {
        const completion = await withTimeout(
          (signal) => provider.chat(request, { model, signal }),
          this.options.timeoutMs,
          provider.name,
        );
        const attempt: Attempt = {
          provider: provider.name,
          model,
          latencyMs: this.now() - started,
          ok: true,
          httpStatus: 200,
          error: null,
          promptTokens: completion.usage?.prompt_tokens ?? null,
          completionTokens: completion.usage?.completion_tokens ?? null,
        };
        attempts.push(attempt);
        onAttempt(attempt);
        return { completion, provider: provider.name, model, attempts };
      } catch (err) {
        const error =
          err instanceof ProviderError
            ? err
            : new ProviderError(provider.name, err instanceof Error ? err.message : String(err), "bad_response");

        const attempt: Attempt = {
          provider: provider.name,
          model,
          latencyMs: this.now() - started,
          ok: false,
          httpStatus: error.status,
          error: error.summary,
          promptTokens: null,
          completionTokens: null,
        };
        attempts.push(attempt);
        onAttempt(attempt);
        logFailure(error, model);

        if (!error.retryable) {
          throw providerRejected(error.status ?? 400, `${provider.name} rejected the request: ${error.message}`);
        }
        failures.push(`${provider.name} (${error.summary})`);
      }
    }

    throw allProvidersFailed(`All providers failed for model "${request.model}": ${failures.join("; ")}`);
  }
}

/**
 * Runs `fn`, but gives up after `ms` milliseconds: it aborts the request
 * (so the connection is closed) and rejects with a timeout error, even if
 * the provider code ignores the abort signal.
 */
async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number, provider: string): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ProviderError(provider, `timed out after ${ms} ms`, "timeout"));
    }, ms);
  });
  try {
    return await Promise.race([fn(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function logFailure(error: ProviderError, model: string): void {
  const fields = { provider: error.provider, model, kind: error.kind, status: error.status, error: error.message };
  if (error.status === 401 || error.status === 403) {
    logger.error(`provider ${error.provider} rejected our API key, check ${error.provider.toUpperCase()}_API_KEY`, fields);
  } else if (error.status === 404) {
    logger.error(`provider ${error.provider} does not know model "${model}", check src/config/models.ts`, fields);
  } else if (!error.retryable) {
    logger.info(`provider ${error.provider} rejected the request as invalid`, fields);
  } else {
    logger.warn(`provider ${error.provider} failed, trying the next one`, fields);
  }
}
