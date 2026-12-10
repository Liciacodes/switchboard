import type { Range } from "./switchboard";

export const RANGES: { value: Range; label: string; period: string; previous: string }[] = [
  { value: "24h", label: "24h", period: "the last 24 hours", previous: "previous 24 h" },
  { value: "7d", label: "7d", period: "the last 7 days", previous: "previous 7 days" },
  { value: "30d", label: "30d", period: "the last 30 days", previous: "previous 30 days" },
];

/** The ?range= value, or 7d when it is missing or unknown. */
export function parseRange(value: string | string[] | undefined): Range {
  return RANGES.find((r) => r.value === value)?.value ?? "7d";
}

export function rangeInfo(range: Range) {
  return RANGES.find((r) => r.value === range)!;
}

export type Trend =
  | { kind: "up" | "down"; percent: number }
  | { kind: "same" }
  /** Nothing in the previous window, so there is no percentage to give. */
  | { kind: "new" }
  | { kind: "none" };

/** How `current` compares with `previous`, rounded to a whole percent. */
export function trend(current: number, previous: number): Trend {
  if (previous === 0) return current === 0 ? { kind: "none" } : { kind: "new" };
  const percent = Math.round(((current - previous) / previous) * 100);
  if (percent === 0) return { kind: "same" };
  return { kind: percent > 0 ? "up" : "down", percent: Math.abs(percent) };
}
