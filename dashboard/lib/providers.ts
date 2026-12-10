/**
 * One colour per provider, like the cords on an old telephone switchboard.
 * The colours are CSS variables (see globals.css) so they adjust in dark mode.
 * A provider added later gets grey until it is given a colour here and there.
 */
const providers: Record<string, { label: string; color: string }> = {
  groq: { label: "Groq", color: "var(--cord-groq)" },
  gemini: { label: "Gemini", color: "var(--cord-gemini)" },
  openrouter: { label: "OpenRouter", color: "var(--cord-openrouter)" },
};

export const CACHE = { label: "Cache", color: "var(--cord-cache)" };
export const NO_ANSWER = { label: "No answer", color: "var(--cord-error)" };

export function providerStyle(name: string): { label: string; color: string } {
  return providers[name] ?? { label: name, color: "var(--cord-other)" };
}
