import type { CSSProperties } from "react";
import { formatNumber } from "@/lib/format";
import type { UsageSummary } from "@/lib/switchboard";

/** The keys with the most requests in the range, each with a bar relative to the busiest. */
export function TopKeys({ keys }: { keys: UsageSummary["topKeys"] }) {
  if (keys.length === 0) return <p className="text-sm text-muted">No requests in this range.</p>;
  const max = keys[0]!.requests;
  return (
    <ol className="space-y-5">
      {keys.map(({ key, requests }, i) => (
        <li key={key?.id ?? i}>
          <div className="flex items-baseline justify-between gap-3">
            <p className="min-w-0 truncate">
              {key ? (
                <>
                  <span className="text-[15px]">{key.name}</span>{" "}
                  <span className="font-mono text-[13px] text-muted">{key.prefix}…</span>
                </>
              ) : (
                <span className="text-muted">Deleted key</span>
              )}
            </p>
            <span className="font-semibold tabular-nums">{formatNumber(requests)}</span>
          </div>
          <div className="mt-2 h-2 rounded-full bg-subtle">
            <div
              className="grow-x h-full rounded-full bg-ink"
              style={{ width: `${(requests / max) * 100}%`, "--delay": `${i * 80}ms` } as CSSProperties}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
