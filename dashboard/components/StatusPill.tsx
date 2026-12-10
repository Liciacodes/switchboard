import { statusPill } from "@/lib/trace";
import type { RequestRecord } from "@/lib/switchboard";

const tones = {
  ok: "bg-ok/10 text-ok-text",
  error: "bg-err/10 text-err",
  // Amber, not orange: orange means Groq.
  fallback: "bg-amber/12 text-amber",
};

/** ✓ 200, ✕ 429, ↻ fallback · 200 … as a coloured pill. The words carry the meaning, not just the colour. */
export function StatusPill({ request }: { request: RequestRecord }) {
  const { tone, icon, text } = statusPill(request);
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-medium whitespace-nowrap tabular-nums ${tones[tone]}`}>
      <span aria-hidden>{icon}</span>
      {text}
    </span>
  );
}
