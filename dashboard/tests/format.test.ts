import { describe, expect, it } from "vitest";
import { formatBucket, formatMs, formatTime, splitMs } from "@/lib/format";

describe("format", () => {
  it("labels a bucket by day or by hour, in UTC", () => {
    expect(formatBucket("2026-12-04T00:00:00.000Z", "day")).toBe("Dec 4");
    expect(formatBucket("2026-12-10T14:00:00.000Z", "hour")).toBe("14:00");
    expect(formatBucket("2026-12-10T00:00:00.000Z", "hour")).toBe("00:00");
  });

  it("shows milliseconds under a second and seconds above", () => {
    expect(formatMs(4)).toBe("4 ms");
    expect(formatMs(412.6)).toBe("413 ms");
    expect(formatMs(2140)).toBe("2.1 s");
    expect(formatMs(16484)).toBe("16 s");
    expect(splitMs(745)).toEqual({ value: "745", unit: "ms" });
    expect(splitMs(1500)).toEqual({ value: "1.5", unit: "s" });
  });

  it("formats a time of day in UTC, optionally with milliseconds", () => {
    expect(formatTime("2026-12-09T18:48:42.155Z")).toBe("18:48:42");
    expect(formatTime("2026-12-09T18:48:42.005Z", true)).toBe("18:48:42.005");
  });
});
