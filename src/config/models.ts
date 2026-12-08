/**
 * Model aliases: the names your apps send as `model`.
 *
 * Each alias maps a provider name to that provider's own model name. A request
 * for an alias tries the providers in PROVIDER_ORDER, each with its model from
 * this table. A provider missing from an alias is simply skipped for it.
 *
 * Your apps can also pin one provider and model, with no fallback:
 *   "groq/openai/gpt-oss-120b"  ->  Groq, model "openai/gpt-oss-120b"
 *
 * Model names were checked against each provider's docs on 2026-12-08.
 * Providers retire models often: if a provider starts answering 404 for a
 * model, the logs will name it, and this table is the place to fix it.
 */
export type ModelAliases = Record<string, Record<string, string>>;

export const modelAliases: ModelAliases = {
  // Good general-purpose quality.
  default: {
    groq: "openai/gpt-oss-120b",
    gemini: "gemini-3.8-flash",
    openrouter: "meta-llama/llama-3.3-70b-instruct",
  },
  // Smaller, faster, cheaper models.
  fast: {
    groq: "openai/gpt-oss-20b",
    gemini: "gemini-3.5-flash-lite",
    openrouter: "meta-llama/llama-3.1-8b-instruct",
  },
};
