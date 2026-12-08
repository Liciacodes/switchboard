import type { CSSProperties } from "react";
import { formatNumber } from "@/lib/format";
import { CACHE, providerStyle } from "@/lib/providers";
import type { UsageSummary } from "@/lib/switchboard";

const GROW_MS = 240; // per segment (matches .grow-x)
const TOTAL_MS = 600; // whole strip

/**
 * Where answered requests came from: the cache or a provider, one coloured
 * segment each. Segments grow in from the left, one after another. Colours are
 * never the only cue: the legend names each segment with its numbers.
 */
export function RoutingStrip({ summary }: { summary: UsageSummary }) {
  const segments = [
    { key: "cache", ...CACHE, count: summary.totals.cacheHits, failedAttempts: 0 },
    ...summary.byProvider.map((p) => ({ key: p.provider, ...providerStyle(p.provider), count: p.answered, failedAttempts: p.failedAttempts })),
  ];
  const answered = segments.reduce((n, s) => n + s.count, 0);
  const share = (count: number) => (answered ? Math.round((count / answered) * 100) : 0);
  const shown = segments.filter((s) => s.count > 0);
  const step = shown.length > 1 ? (TOTAL_MS - GROW_MS) / (shown.length - 1) : 0;

  return (
    <div>
      <div
        role="img"
        aria-label={answered ? `Answered by: ${shown.map((s) => `${s.label} ${share(s.count)}%`).join(", ")}` : "No answered requests yet"}
        className="flex h-3 gap-[2px] overflow-hidden rounded-full bg-canvas"
      >
        {shown.map((s, i) => (
          <div
            key={s.key}
            title={`${s.label}: ${formatNumber(s.count)} (${share(s.count)}%)`}
            className="grow-x h-full"
            style={{ flex: `${s.count} 1 0`, backgroundColor: s.color, "--delay": `${Math.round(i * step)}ms` } as CSSProperties}
          />
        ))}
      </div>

      {answered === 0 && <p className="mt-4 text-sm text-muted">No requests answered in the last 7 days.</p>}

      <ul className="mt-5 grid gap-x-10 gap-y-3 sm:grid-cols-2">
        {segments.map((s) => (
          <li key={s.key} className="flex items-baseline justify-between gap-4 text-sm">
            <span className="flex items-center gap-2">
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
              {s.label}
              {s.failedAttempts > 0 && (
                <span className="text-xs text-muted">
                  {formatNumber(s.failedAttempts)} failed {s.failedAttempts === 1 ? "attempt" : "attempts"}
                </span>
              )}
            </span>
            <span className="tabular-nums text-muted">
              <span className="font-medium text-ink">{formatNumber(s.count)}</span> · {share(s.count)}%
            </span>
          </li>
        ))}
      </ul>

      {summary.totals.errors > 0 && (
        <p className="mt-4 flex items-center gap-2 text-sm text-muted">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-err" />
          {formatNumber(summary.totals.errors)} {summary.totals.errors === 1 ? "request" : "requests"} got no answer from any provider
        </p>
      )}
    </div>
  );
}
