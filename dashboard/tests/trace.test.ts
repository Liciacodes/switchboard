import { describe, expect, it } from "vitest";
import type { RequestAttempt, RequestRecord } from "@/lib/switchboard";
import { explain, failureReason, requestStart, shownProvider, statusPill } from "@/lib/trace";

let n = 0;
const attempt = (fields: Partial<RequestAttempt>): RequestAttempt => ({
  id: `a${++n}`,
  createdAt: "2026-12-09T18:48:57.156Z",
  provider: "groq",
  model: "openai/gpt-oss-120b",
  status: "success",
  httpStatus: 200,
  latencyMs: 600,
  promptTokens: 10,
  completionTokens: 20,
  cacheHit: false,
  error: null,
  ...fields,
});
const timeout = attempt({ status: "error", httpStatus: null, error: "timeout: timed out after 15000 ms", latencyMs: 15_000 });
const unavailable = (provider: string) => attempt({ provider, status: "error", httpStatus: 503, error: "503: Service Unavailable" });
const request = (attempts: RequestAttempt[], fields: Partial<RequestRecord> = {}): RequestRecord => {
  const answer = attempts.find((a) => a.status === "success");
  return {
    requestId: "req-1",
    requestedModel: "default",
    at: attempts[0]!.createdAt,
    answeredBy: answer?.provider ?? null,
    ok: Boolean(answer),
    cacheHit: attempts.some((a) => a.cacheHit),
    fallback: attempts.filter((a) => a.provider !== null).length > 1,
    latencyMs: attempts.reduce((t, a) => t + a.latencyMs, 0),
    attempts,
    key: null,
    ...fields,
  };
};

const cacheHit = request([attempt({ provider: null, cacheHit: true, latencyMs: 9, promptTokens: null, completionTokens: null })]);
const firstTry = request([attempt({})]);
const fellBack = request([timeout, attempt({ provider: "gemini", model: "gemini-3.8-flash", latencyMs: 820 })]);
const allFailed = request([unavailable("groq"), unavailable("gemini")]);
const pinned429 = request([attempt({ status: "error", httpStatus: 429, error: "429: Rate limit reached" })], { requestedModel: "groq/llama-3.1-8b-instant" });
const invalid = request([attempt({ status: "error", httpStatus: 400, error: "400: messages is required" })]);

describe("status pill", () => {
  it("marks answers, fallbacks and failures", () => {
    expect(statusPill(firstTry)).toEqual({ tone: "ok", icon: "✓", text: "200" });
    expect(statusPill(cacheHit)).toEqual({ tone: "ok", icon: "✓", text: "200" });
    expect(statusPill(fellBack)).toEqual({ tone: "fallback", icon: "↻", text: "fallback · 200" });
    expect(statusPill(allFailed)).toEqual({ tone: "error", icon: "✕", text: "no answer" });
    expect(statusPill(pinned429)).toEqual({ tone: "error", icon: "✕", text: "429" });
    expect(statusPill(request([timeout], { requestedModel: "groq/x" }))).toEqual({ tone: "error", icon: "✕", text: "timeout" });
  });

  it("shows who answered, the cache, or the last provider tried", () => {
    expect(shownProvider(fellBack)).toBe("gemini");
    expect(shownProvider(cacheHit)).toBeNull();
    expect(shownProvider(allFailed)).toBe("gemini");
  });
});

describe("failure reasons", () => {
  it("says why an attempt failed, briefly", () => {
    expect(failureReason(timeout)).toBe("timeout after 15,000 ms");
    expect(failureReason(unavailable("groq"))).toBe("503 Service Unavailable");
    expect(failureReason(attempt({ status: "error", httpStatus: null, error: "network: fetch failed" }))).toBe("network error");
    expect(failureReason(attempt({ status: "error", httpStatus: 502, error: `502: ${"x".repeat(200)}` }))).toHaveLength(70);
  });

  it("puts the request's arrival before its first attempt ended", () => {
    expect(requestStart(fellBack).toISOString()).toBe("2026-12-09T18:48:42.156Z");
  });
});

describe("explanation", () => {
  it("covers every way a request can go", () => {
    expect(explain(cacheHit)).toMatch(/^Switchboard had already answered this exact request.* 9 ms without calling any provider\.$/);
    expect(explain(firstTry)).toBe("Groq answered on the first try.");
    expect(explain(fellBack)).toBe(
      "Groq timed out, so Switchboard plugged the request into the next provider. The caller got one normal answer from Gemini and never saw the failure.",
    );
    expect(explain(allFailed)).toBe("Every provider failed: Groq answered 503 and Gemini answered 503. The caller got an error.");
    expect(explain(pinned429)).toBe("This request pinned Groq, so there was no fallback: Groq answered 429, and the caller got that error.");
    expect(explain(invalid)).toMatch(/^Groq rejected the request as invalid \(400\)\. Switchboard didn't try another provider/);
    expect(explain(request([unavailable("groq")]))).toBe("Groq answered 503 and there was no other provider to try, so the caller got an error.");
  });

  it("lists several failures before the answer", () => {
    const r = request([timeout, unavailable("openrouter"), attempt({ provider: "gemini" })]);
    expect(explain(r)).toMatch(/^Groq timed out and OpenRouter answered 503, so Switchboard/);
  });
});
