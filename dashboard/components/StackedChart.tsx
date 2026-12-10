import type { CSSProperties } from "react";
import { formatBucket, formatNumber } from "@/lib/format";
import { CACHE, NO_ANSWER, providerStyle } from "@/lib/providers";
import type { UsageSummary } from "@/lib/switchboard";

/**
 * Requests per day (or hour) as plain HTML bars, stacked by who answered:
 * cache at the bottom, then each provider, then "no answer" on top. Bars grow
 * up once on load; hovering or focusing a bar shows its numbers. A hidden
 * table carries the same data for screen readers.
 */
export function StackedChart({ summary }: { summary: UsageSummary }) {
  const { buckets, bucket } = summary;
  const providers = summary.byProvider.map((p) => p.provider);
  const max = Math.max(1, ...buckets.map((b) => b.requests));
  const few = buckets.length <= 7;
  const labelEvery = few ? 1 : bucket === "hour" ? 4 : 5;

  const stack = (b: UsageSummary["buckets"][number]) => [
    { key: "cache", ...CACHE, count: b.cacheHits },
    ...providers.map((p) => ({ key: p, ...providerStyle(p), count: b.answeredBy[p] ?? 0 })),
    { key: "none", ...NO_ANSWER, count: b.errors },
  ];

  return (
    <figure>
      <div aria-hidden className="relative h-56 border-b border-line sm:h-64">
        <span className="absolute top-0 left-0 text-xs text-muted tabular-nums">{formatNumber(max)}</span>
        <div className={`absolute inset-0 top-6 flex items-end ${few ? "gap-2 sm:gap-5" : "gap-[3px] sm:gap-1.5"}`}>
          {buckets.map((b, i) => {
            const height = (b.requests / max) * 100;
            const align = i < buckets.length / 3 ? "left-0" : i > (buckets.length * 2) / 3 ? "right-0" : "left-1/2 -translate-x-1/2";
            const parts = stack(b);
            return (
              <div key={b.start} tabIndex={0} className="group relative flex h-full flex-1 items-end justify-center rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-ink/30">
                <div
                  className="grow-y flex w-full flex-col-reverse gap-[2px] transition-opacity duration-150 group-hover:opacity-85"
                  style={{ height: `${height}%`, "--delay": `${i * (few ? 50 : 15)}ms` } as CSSProperties}
                >
                  {parts
                    .filter((p) => p.count > 0)
                    .map((p) => (
                      <div
                        key={p.key}
                        className={`min-h-[2px] ${few ? "rounded-[5px]" : "rounded-[2px]"}`}
                        style={{ flex: `${p.count} 1 0`, backgroundColor: p.color }}
                      />
                    ))}
                </div>
                <div
                  className={`pointer-events-none absolute z-10 w-max rounded-control border border-line bg-panel px-3 py-2 text-xs opacity-0 shadow-sm transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 ${align}`}
                  style={{ bottom: `calc(${height}% + 8px)` }}
                >
                  <p className="font-medium">
                    {formatBucket(b.start, bucket)} · {formatNumber(b.requests)} {b.requests === 1 ? "request" : "requests"}
                  </p>
                  {parts
                    .filter((p) => p.count > 0)
                    .reverse()
                    .map((p) => (
                      <p key={p.key} className="mt-1 flex items-center gap-1.5 tabular-nums text-muted">
                        <span className="size-2 rounded-full" style={{ backgroundColor: p.color }} />
                        {p.label} <span className="text-ink">{formatNumber(p.count)}</span>
                      </p>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div aria-hidden className={`mt-2.5 flex ${few ? "gap-2 sm:gap-5" : "gap-[3px] sm:gap-1.5"}`}>
        {buckets.map((b, i) => {
          // Labels hang centred under their bar without taking width, so they can never widen the row;
          // the last one is aligned to the right edge instead.
          // On phones, long ranges show every other label so they don't collide.
          const last = i === buckets.length - 1;
          const fromEnd = buckets.length - 1 - i;
          const phoneHidden = !few && (fromEnd / labelEvery) % 2 === 1;
          return (
            <span key={b.start} className="relative h-5 min-w-0 flex-1">
              {fromEnd % labelEvery === 0 && (
                <span
                  className={`absolute top-0 text-xs whitespace-nowrap text-muted sm:block sm:text-sm ${phoneHidden ? "hidden" : ""} ${few ? "left-1/2 -translate-x-1/2" : last ? "right-0" : "left-1/2 -translate-x-1/2"}`}
                >
                  {formatBucket(b.start, bucket)}
                </span>
              )}
            </span>
          );
        })}
      </div>

      {/* sr-only on a wrapper: a table ignores the 1px width and can widen the page. */}
      <div className="sr-only">
        <table>
          <caption>Requests per {bucket} (UTC), by who answered</caption>
          <thead>
            <tr>
              <th scope="col">{bucket === "day" ? "Day" : "Hour"}</th>
              <th scope="col">Requests</th>
              <th scope="col">Cache</th>
              {providers.map((p) => (
                <th key={p} scope="col">
                  {providerStyle(p).label}
                </th>
              ))}
              <th scope="col">No answer</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <tr key={b.start}>
                <th scope="row">{formatBucket(b.start, bucket)}</th>
                <td>{b.requests}</td>
                <td>{b.cacheHits}</td>
                {providers.map((p) => (
                  <td key={p}>{b.answeredBy[p] ?? 0}</td>
                ))}
                <td>{b.errors}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
