/**
 * One colour per provider, like the cords on an old telephone switchboard.
 * A provider added later gets grey until it is given a colour here.
 */
const providers: Record<string, { label: string; color: string }> = {
  groq: { label: "Groq", color: "#E8590C" },
  gemini: { label: "Gemini", color: "#3B5BDB" },
  openrouter: { label: "OpenRouter", color: "#7048E8" },
};

export const CACHE = { label: "Cache", color: "#2B8A3E" };

export function providerStyle(name: string): { label: string; color: string } {
  return providers[name] ?? { label: name, color: "#868E96" };
}
