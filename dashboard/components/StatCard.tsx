import type { CSSProperties } from "react";
import { formatNumber } from "@/lib/format";

/** One headline number. It counts up once when the page loads (see .count-up in globals.css). */
export function StatCard({ label, value, unit }: { label: string; value: number | null; unit?: string }) {
  return (
    <div className="panel p-4 sm:p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
        {value === null ? (
          <span title="No data yet">–</span>
        ) : (
          <>
            <CountUp value={Math.round(value)} />
            {unit && <span className="ml-0.5 text-base font-medium text-muted">{unit}</span>}
          </>
        )}
      </p>
    </div>
  );
}

function CountUp({ value }: { value: number }) {
  // A CSS counter has no thousands separator, so above 999 the thousands are
  // written out and only the last three digits count up.
  const big = value >= 1000;
  return (
    <>
      <span className="sr-only">{formatNumber(value)}</span>
      <span aria-hidden>
        {big && `${formatNumber(Math.floor(value / 1000))},`}
        <span className={big ? "count-up pad3" : "count-up"} style={{ "--to": big ? value % 1000 : value } as CSSProperties} />
      </span>
    </>
  );
}
