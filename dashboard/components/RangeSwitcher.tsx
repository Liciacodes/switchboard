import Link from "next/link";
import { RANGES } from "@/lib/overview";
import type { Range } from "@/lib/switchboard";

/** 24h / 7d / 30d. Each is a link (?range=), so the choice is in the URL and the page renders on the server. */
export function RangeSwitcher({ current }: { current: Range }) {
  return (
    <nav aria-label="Time range" className="inline-flex rounded-control border border-line bg-panel p-1">
      {RANGES.map(({ value, label, period }) => {
        const active = value === current;
        return (
          <Link
            key={value}
            href={value === "7d" ? "/" : `/?range=${value}`}
            scroll={false}
            aria-current={active ? "page" : undefined}
            aria-label={`Show ${period}`}
            className={`min-w-14 rounded-[7px] px-3.5 py-1.5 text-center text-[15px] tabular-nums transition-colors duration-150 ${
              active ? "bg-ink font-medium text-panel" : "text-muted hover:bg-subtle hover:text-ink"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
