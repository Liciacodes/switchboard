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
