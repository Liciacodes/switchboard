import { describe, expect, it } from "vitest";
import { parseFilters, requestsHref } from "@/lib/requests";

const KEY = "635c0197-4c87-4293-8120-94a17ee433ab";

describe("request filters in the URL", () => {
  it("keeps only values Switchboard accepts", () => {
    expect(parseFilters({ provider: "gemini", status: "fallback", key: KEY, cache: "miss", q: " 9e23 " })).toEqual({
      provider: "gemini",
      status: "fallback",
      key: KEY,
      cache: "miss",
      q: "9e23",
    });
    expect(parseFilters({ provider: "Groq!", status: "failed", key: "not-a-key", cache: "yes", q: "  " })).toEqual({});
    expect(parseFilters({ status: ["ok", "error"] })).toEqual({ status: "ok" });
    expect(parseFilters({ q: "x".repeat(200) }).q).toHaveLength(128);
  });

  it("builds links that leave out empty values and can open a request", () => {
    expect(requestsHref({})).toBe("/requests");
    expect(requestsHref({ status: "fallback", provider: "" })).toBe("/requests?status=fallback");
    expect(requestsHref({ q: "a b" }, "req-1")).toBe("/requests?q=a+b&request=req-1");
  });
});
