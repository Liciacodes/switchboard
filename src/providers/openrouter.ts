import { createOpenAICompatibleProvider } from "./openaiCompatible.js";
import type { ProviderFactory } from "./types.js";

// OpenRouter: one API in front of many hosted models. Key from OPENROUTER_API_KEY.
export const createOpenRouter: ProviderFactory = ({ apiKey, fetch }) =>
  createOpenAICompatibleProvider({ name: "openrouter", baseUrl: "https://openrouter.ai/api/v1", apiKey, fetch });
