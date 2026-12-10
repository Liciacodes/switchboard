const number = new Intl.NumberFormat("en-US");

export const formatNumber = (n: number) => number.format(n);

/** "2026-12-08" -> "Dec 8" (the date is a UTC day, so format it in UTC). */
export function formatDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

const dateTime = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

/** "2026-12-08T14:03:21.000Z" -> "Dec 8, 14:03" (UTC, like the rest of the dashboard). */
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));

const hour = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });

/** A bucket's start as a label: "Dec 8" for a day, "14:00" for an hour (UTC). */
export function formatBucket(start: string, bucket: "hour" | "day"): string {
  return bucket === "day" ? formatDay(start.slice(0, 10)) : hour.format(new Date(start));
}

/** 412 -> "412 ms", 2140 -> "2.1 s", 16484 -> "16 s". */
export function formatMs(ms: number): string {
  const { value, unit } = splitMs(ms);
  return `${value} ${unit}`;
}

/** The same, as a number and a unit (for a big number with a small unit). */
export function splitMs(ms: number): { value: string; unit: "ms" | "s" } {
  if (ms < 1_000) return { value: formatNumber(Math.round(ms)), unit: "ms" };
  return { value: (ms / 1_000).toFixed(ms < 10_000 ? 1 : 0), unit: "s" };
}

const clock = new Intl.DateTimeFormat("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: "UTC" });

/** "09:40:58" (UTC). With `ms`: "09:40:58.104". */
export function formatTime(date: Date | string, ms = false): string {
  const d = new Date(date);
  return ms ? `${clock.format(d)}.${String(d.getUTCMilliseconds()).padStart(3, "0")}` : clock.format(d);
}
