import type { CSSProperties, ReactNode } from "react";
import { formatNumber } from "@/lib/format";
import { Sparkline } from "./Sparkline";

/**
 * One headline number with a context line and a sparkline. Whole numbers
 * count up once when the page loads (see .count-up in globals.css).
 */
export function StatCard({
  label,
  value,
  unit,
  context,
  spark,
  sparkColor,
}: {
  label: string;
  /** A number counts up; a string (e.g. "2.1") is shown as is; null shows a dash. */
  value: number | string | null;
  unit?: string;
  context: ReactNode;
  spark: (number | null)[];
  sparkColor: string;
}) {
  return (
    <div className="panel panel-hover flex flex-col p-5 sm:p-6">
      <p className="text-sm text-muted sm:text-[15px]">{label}</p>
      <p className="mt-2 text-4xl font-bold tracking-tight tabular-nums sm:text-[44px] sm:leading-none">
        {value === null ? (
          <span title="No data yet">–</span>
        ) : (
          <>
            {typeof value === "number" ? <CountUp value={Math.round(value)} /> : value}
            {unit && <span className="ml-1 text-lg font-medium tracking-normal text-muted sm:text-xl">{unit}</span>}
          </>
        )}
      </p>
      <p className="mt-3 min-h-5 text-sm text-muted">{context}</p>
      <div className="mt-auto pt-4">
        <Sparkline values={spark} color={sparkColor} />
      </div>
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
