const number = new Intl.NumberFormat("en-US");

export const formatNumber = (n: number) => number.format(n);

/** "2026-12-08" -> "Dec 8" (the date is a UTC day, so format it in UTC). */
export function formatDay(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
