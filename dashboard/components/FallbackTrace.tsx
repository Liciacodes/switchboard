import type { CSSProperties, ReactNode } from "react";
import { formatNumber, formatTime } from "@/lib/format";
import { CACHE, providerStyle } from "@/lib/providers";
import type { RequestRecord } from "@/lib/switchboard";
import { failureReason, requestStart } from "@/lib/trace";

const STEP_MS = 380; // one jack after another; the cord between them draws in the gap

/**
 * One request's journey as a cord diagram: the request comes in, then each
 * attempt is a jack in that provider's colour (✕ failed, ✓ answered), joined by
 * cords. It plays once when the drawer opens (see .cord / .jack in globals.css).
 */
export function FallbackTrace({ request: r }: { request: RequestRecord }) {
  const nodes: { key: string; color: string; icon: ReactNode; title: ReactNode; detail: string }[] = [
    {
      key: "in",
      color: "var(--ink)",
      icon: <ArrowIcon />,
      title: <span className="font-semibold">Request in</span>,
      detail: `${formatTime(requestStart(r), true)} UTC`,
    },
    ...r.attempts.map((a, i) => {
      const last = i === r.attempts.length - 1;
      const { label, color } = a.provider === null ? CACHE : providerStyle(a.provider);
      const tokens = (a.promptTokens ?? 0) + (a.completionTokens ?? 0);
      const ok = a.status === "success";
      return {
        key: a.id,
        color,
        icon: ok ? <CheckIcon /> : <CrossIcon />,
        title: (
          <>
            <span className="font-semibold">{label}</span>
            <span className="text-muted"> · </span>
            {a.provider === null ? "saved answer" : <span className="break-all">{a.model}</span>}
          </>
        ),
        detail: ok
          ? `answered in ${formatNumber(a.latencyMs)} ms${tokens ? ` · ${formatNumber(tokens)} tokens` : ""}`
          : `${failureReason(a)} · ${last ? (r.fallback ? "no provider left" : "returned to the caller") : "moved on"}`,
      };
    }),
  ];

  return (
    <ol aria-label="Attempts, in order">
      {nodes.map((n, i) => (
        <li key={n.key} className="relative flex gap-4 pb-8 last:pb-0">
          {i < nodes.length - 1 && (
            <span
              aria-hidden
              className="cord absolute top-10 bottom-0 left-[18.5px] w-[3px] rounded-full"
              style={{ backgroundColor: nodes[i + 1]!.color, "--delay": `${i * STEP_MS + 140}ms` } as CSSProperties}
            />
          )}
          <span
            aria-hidden
            className="jack relative z-10 grid size-10 shrink-0 place-items-center rounded-full border-[3px] bg-panel"
            style={{ borderColor: n.color, "--delay": `${i * STEP_MS}ms` } as CSSProperties}
          >
            {n.icon}
          </span>
          <div className="min-w-0 pt-1">
            <p className="text-[15px] leading-snug">{n.title}</p>
            <p className="mt-0.5 text-sm text-muted">{n.detail}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

const ArrowIcon = () => (
  <svg viewBox="0 0 16 16" className="size-4 text-ink">
    <path d="M2 8h9M8 4.5 11.5 8 8 11.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="14" cy="8" r="1.2" fill="currentColor" />
  </svg>
);
const CheckIcon = () => (
  <svg viewBox="0 0 16 16" className="size-4 text-ok">
    <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const CrossIcon = () => (
  <svg viewBox="0 0 16 16" className="size-4 text-err">
    <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);
