import { createOpenAICompatibleProvider } from "./openaiCompatible.js";
import type { ProviderFactory } from "./types.js";

// Groq: OpenAI-compatible API. Key from GROQ_API_KEY.
export const createGroq: ProviderFactory = ({ apiKey, fetch }) =>
  createOpenAICompatibleProvider({ name: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey, fetch });
