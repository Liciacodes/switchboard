import { createOpenAICompatibleProvider } from "./openaiCompatible.js";
import type { ProviderFactory } from "./types.js";

// Google Gemini, through Google's OpenAI-compatible endpoint. Key from GEMINI_API_KEY.
export const createGemini: ProviderFactory = ({ apiKey, fetch }) =>
  createOpenAICompatibleProvider({
    name: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    apiKey,
    fetch,
  });
