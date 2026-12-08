import type { Config } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { createGemini } from "./gemini.js";
import { createGroq } from "./groq.js";
import { createOpenRouter } from "./openrouter.js";
import type { Provider, ProviderFactory } from "./types.js";

/**
 * Every provider Switchboard knows about. To add one (say Mistral):
 *   1. write src/providers/mistral.ts (usually 5 lines, like groq.ts)
 *   2. add one line here:  mistral: createMistral,
 * Then set MISTRAL_API_KEY, add "mistral" to PROVIDER_ORDER, and give it a
 * model in src/config/models.ts.
 */
export const providerFactories: Record<string, ProviderFactory> = {
  groq: createGroq,
  gemini: createGemini,
  openrouter: createOpenRouter,
};

/**
 * Builds the providers in PROVIDER_ORDER. A provider with no API key is
 * skipped (with a warning). An unknown name stops startup, since it is
 * almost certainly a typo.
 */
export function buildProviders(
  config: Config["providers"],
  factories: Record<string, ProviderFactory> = providerFactories,
  fetchImpl?: typeof fetch,
): Provider[] {
  const providers: Provider[] = [];
  for (const name of config.order) {
    const factory = factories[name];
    if (!factory) {
      throw new Error(`Unknown provider "${name}" in PROVIDER_ORDER. Known providers: ${Object.keys(factories).join(", ")}`);
    }
    const apiKey = config.apiKeys[name];
    if (!apiKey) {
      logger.warn("provider skipped: no API key", { provider: name, envVar: `${name.toUpperCase()}_API_KEY` });
      continue;
    }
    providers.push(factory({ apiKey, ...(fetchImpl ? { fetch: fetchImpl } : {}) }));
  }
  return providers;
}
