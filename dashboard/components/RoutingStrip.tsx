import type { CSSProperties } from "react";
import { formatNumber } from "@/lib/format";
import { CACHE, NO_ANSWER, providerStyle } from "@/lib/providers";
import type { UsageSummary } from "@/lib/switchboard";

const GROW_MS = 240; // per segment (matches .grow-x)
const TOTAL_MS = 600; // whole strip

/**
 * Who answered each request: the cache, a provider, or nobody. One coloured
 * segment each, out of all requests; they grow in from the left, one after
 * another. Wide segments carry their label; the legend always has the numbers,
 * so colour is never the only cue.
 */
export function RoutingStrip({ summary }: { summary: UsageSummary }) {
  const { totals } = summary;
  const segments = [
    { key: "cache", ...CACHE, count: totals.cacheHits, failedAttempts: 0 },
    ...summary.byProvider.map((p) => ({ key: p.provider, ...providerStyle(p.provider), count: p.answered, failedAttempts: p.failedAttempts })),
    { key: "none", ...NO_ANSWER, count: totals.errors, failedAttempts: 0 },
  ];
  const share = (count: number) => (totals.requests ? count / totals.requests : 0);
  const percent = (count: number) => `${Math.round(share(count) * 100)}%`;
  const shown = segments.filter((s) => s.count > 0);
  const step = shown.length > 1 ? (TOTAL_MS - GROW_MS) / (shown.length - 1) : 0;

  return (
    <div>
      <div
        role="img"
        aria-label={`Answered by: ${shown.map((s) => `${s.label} ${percent(s.count)}`).join(", ")}`}
        className="flex h-12 gap-[3px] sm:h-14"
      >
        {shown.map((s, i) => (
          <div
            key={s.key}
            title={`${s.label}: ${formatNumber(s.count)} (${percent(s.count)})`}
            className="grow-x flex h-full min-w-1.5 items-center overflow-hidden rounded-[8px] first:rounded-l-control last:rounded-r-control"
            style={{ flex: `${s.count} 1 0`, backgroundColor: s.color, "--delay": `${Math.round(i * step)}ms` } as CSSProperties}
          >
            {/* Labels only where they fit: phones need a wider segment than desktops. */}
            {share(s.count) >= 0.12 && (
              <span
                aria-hidden
                className={`truncate px-3 text-[15px] font-semibold text-white sm:px-4 ${share(s.count) >= 0.3 ? "" : "hidden sm:inline"}`}
              >
                {s.label} {percent(s.count)}
              </span>
            )}
          </div>
        ))}
      </div>

      <ul className="mt-5 flex flex-wrap gap-x-8 gap-y-2.5 text-[15px]">
        {segments
          .filter((s) => s.count > 0 || s.failedAttempts > 0)
          .map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
              <span>{s.label}</span>
              <span className="font-semibold tabular-nums">{formatNumber(s.count)}</span>
              <span className="text-muted tabular-nums">{percent(s.count)}</span>
              {s.failedAttempts > 0 && (
                <span className="text-muted">
                  · {formatNumber(s.failedAttempts)} failed {s.failedAttempts === 1 ? "attempt" : "attempts"}
                </span>
              )}
            </li>
          ))}
      </ul>
    </div>
  );
}
