import type { CSSProperties } from "react";
import { formatDay, formatNumber } from "@/lib/format";
import type { UsageSummary } from "@/lib/switchboard";

/**
 * Requests per day as plain HTML bars (no chart library). Bars grow up once on
 * load; hovering or focusing a bar shows that day's numbers. A hidden table
 * carries the same data for screen readers.
 */
export function DailyChart({ days }: { days: UsageSummary["perDay"] }) {
  const max = niceMax(Math.max(0, ...days.map((d) => d.requests)));
  const labelEvery = Math.ceil(days.length / 10);

  return (
    <figure>
      <div aria-hidden className="relative h-48">
        {[max, max / 2, 0].map((v) => (
          <div key={v} className="absolute right-0 left-10 border-t border-line" style={{ top: `${100 - (v / max) * 100}%` }}>
            <span className="absolute -left-10 w-8 -translate-y-1/2 text-right text-xs text-muted tabular-nums">{formatNumber(v)}</span>
          </div>
        ))}

        <div className="absolute inset-y-0 right-0 left-10 flex items-end gap-1 sm:gap-2">
          {days.map((d, i) => {
            const height = (d.requests / max) * 100;
            const align = i === 0 ? "left-0" : i === days.length - 1 ? "right-0" : "left-1/2 -translate-x-1/2";
            return (
              <div key={d.date} tabIndex={0} className="group relative flex h-full flex-1 items-end justify-center outline-none">
                <div
                  className="grow-y w-full max-w-12 rounded-t-[4px] bg-ink/75 transition-colors duration-150 group-hover:bg-ink group-focus-visible:bg-ink"
                  style={{ height: `${height}%`, "--delay": `${i * 40}ms` } as CSSProperties}
                />
                <div
                  className={`pointer-events-none absolute z-10 w-max rounded-md border border-line bg-panel px-3 py-2 text-xs opacity-0 shadow-sm transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 ${align}`}
                  style={{ bottom: `calc(${height}% + 8px)` }}
                >
                  <p className="font-medium">{formatDay(d.date)}</p>
                  <p className="mt-1 tabular-nums text-muted">
                    <span className="text-ink">{formatNumber(d.requests)}</span> requests
                  </p>
                  <p className="tabular-nums text-muted">
                    <span className="text-ink">{formatNumber(d.cacheHits)}</span> cache hits
                  </p>
                  <p className="tabular-nums text-muted">
                    <span className="text-ink">{formatNumber(d.errors)}</span> errors
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div aria-hidden className="mt-2 ml-10 flex gap-1 sm:gap-2">
        {days.map((d, i) => (
          <span key={d.date} className="flex-1 text-center text-xs text-muted">
            {i % labelEvery === 0 ? formatDay(d.date) : ""}
          </span>
        ))}
      </div>

      <table className="sr-only">
        <caption>Requests per day (UTC)</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Requests</th>
            <th scope="col">Cache hits</th>
            <th scope="col">Errors</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <th scope="row">{formatDay(d.date)}</th>
              <td>{d.requests}</td>
              <td>{d.cacheHits}</td>
              <td>{d.errors}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** A round top for the axis whose half is also a whole number: 4, 6, 8, 10, 20, 40, 60, ... */
function niceMax(value: number): number {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value));
  return [2, 4, 6, 8, 10].map((n) => n * power).find((n) => n >= value) ?? 10 * power;
}
