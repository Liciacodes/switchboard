import { describe, expect, it } from "vitest";
import { parseRange, rangeInfo, trend } from "@/lib/overview";
import { sparklinePath } from "@/lib/sparkline";

describe("ranges", () => {
  it("reads ?range=, falling back to 7d", () => {
    expect(parseRange("24h")).toBe("24h");
    expect(parseRange("30d")).toBe("30d");
    expect(parseRange(undefined)).toBe("7d");
    expect(parseRange("90d")).toBe("7d");
    expect(parseRange(["30d", "24h"])).toBe("7d");
    expect(rangeInfo("24h")).toMatchObject({ period: "the last 24 hours", previous: "previous 24 h" });
  });
});

describe("trend", () => {
  it("compares with the previous window as a whole percent", () => {
    expect(trend(112, 100)).toEqual({ kind: "up", percent: 12 });
    expect(trend(94, 112)).toEqual({ kind: "down", percent: 16 });
    expect(trend(100, 100)).toEqual({ kind: "same" });
    expect(trend(1001, 1000)).toEqual({ kind: "same" });
  });

  it("gives no percentage when the previous window was empty", () => {
    expect(trend(5, 0)).toEqual({ kind: "new" });
    expect(trend(0, 0)).toEqual({ kind: "none" });
  });
});

describe("sparklinePath", () => {
  it("spreads points across the width and scales between the lowest and highest value", () => {
    expect(sparklinePath([0, 10], 100, 20, 0)).toBe("M0 20L100 0");
    expect(sparklinePath([5, 0, 10], 100, 20, 0)).toBe("M0 10L50 20L100 0");
  });

  it("draws a flat line in the middle and a single value in the centre", () => {
    expect(sparklinePath([3, 3, 3], 100, 20, 0)).toBe("M0 10L50 10L100 10");
    expect(sparklinePath([7], 100, 20, 0)).toBe("M50 10");
  });

  it("breaks the line at empty buckets, and draws nothing with no values", () => {
    expect(sparklinePath([1, null, 1, 2], 90, 20, 0)).toBe("M0 20M60 20L90 0");
    expect(sparklinePath([null, null], 100, 20)).toBe("");
    expect(sparklinePath([], 100, 20)).toBe("");
  });
});
