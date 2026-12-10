import { formatNumber } from "./format";
import { CACHE, providerStyle } from "./providers";
import type { RequestAttempt, RequestRecord } from "./switchboard";

/**
 * Words for one request's journey: its status pill, why each attempt failed,
 * and a plain-English summary. Pure functions, so they are easy to test.
 */

export type Tone = "ok" | "error" | "fallback";

/** The status pill: ✓ 200, ✕ 429, ✕ timeout, ↻ fallback · 200, ✕ no answer. */
export function statusPill(r: RequestRecord): { tone: Tone; icon: string; text: string } {
  if (r.ok) return r.fallback ? { tone: "fallback", icon: "↻", text: "fallback · 200" } : { tone: "ok", icon: "✓", text: "200" };
  if (r.fallback) return { tone: "error", icon: "✕", text: "no answer" };
  const last = r.attempts.at(-1);
  return { tone: "error", icon: "✕", text: last?.httpStatus ? String(last.httpStatus) : failureKind(last) };
}

/** Who to show in the Provider column: who answered, the cache, or the last provider tried. */
export function shownProvider(r: RequestRecord): string | null {
  if (r.cacheHit) return null;
  return r.answeredBy ?? r.attempts.findLast((a) => a.provider !== null)?.provider ?? null;
}

function failureKind(a: RequestAttempt | undefined): string {
  const kind = a?.error?.split(":")[0];
  return kind === "timeout" ? "timeout" : kind === "network" ? "network" : "error";
}

/** Why an attempt failed, short: "timeout after 15,000 ms", "503 Service Unavailable", "network error". */
export function failureReason(a: RequestAttempt): string {
  const error = a.error ?? "";
  const message = error.slice(error.indexOf(":") + 1).trim();
  if (a.httpStatus === null) {
    if (error.startsWith("timeout")) {
      const ms = /(\d+)\s*ms/.exec(error)?.[1];
      return ms ? `timeout after ${formatNumber(Number(ms))} ms` : "timeout";
    }
    if (error.startsWith("network")) return "network error";
    return message ? truncate(message) : "failed";
  }
  return truncate(`${a.httpStatus} ${message}`.trim());
}

/** The same reason as a verb, for sentences: "timed out", "answered 503", "couldn't be reached". */
function failedVerb(a: RequestAttempt): string {
  if (a.httpStatus !== null) return `answered ${a.httpStatus}`;
  if (a.error?.startsWith("timeout")) return "timed out";
  if (a.error?.startsWith("network")) return "couldn't be reached";
  return "failed";
}

const name = (provider: string | null) => (provider === null ? CACHE.label : providerStyle(provider).label);

/** When the request reached Switchboard: its first entry's time minus that attempt's duration. */
export function requestStart(r: RequestRecord): Date {
  const first = r.attempts[0];
  return new Date(new Date(r.at).getTime() - (first?.latencyMs ?? 0));
}

/** A plain-English summary of what happened. */
export function explain(r: RequestRecord): string {
  const failed = r.attempts.filter((a) => a.status === "error");
  const answer = r.attempts.find((a) => a.status === "success");
  const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
  const failures = list(failed.map((a) => `${name(a.provider)} ${failedVerb(a)}`));

  if (r.cacheHit) {
    return `Switchboard had already answered this exact request, so it replied from its cache in ${formatNumber(r.latencyMs)} ms without calling any provider.`;
  }
  if (answer && failed.length === 0) return `${name(answer.provider)} answered on the first try.`;
  if (answer) {
    return `${failures}, so Switchboard plugged the request into the next provider. The caller got one normal answer from ${name(answer.provider)} and never saw the failure.`;
  }
  const last = failed.at(-1);
  if (last && (last.httpStatus === 400 || last.httpStatus === 422)) {
    return `${name(last.provider)} rejected the request as invalid (${last.httpStatus}). Switchboard didn't try another provider, because a bad request would fail everywhere, so the caller got that error.`;
  }
  if (failed.length > 1) return `Every provider failed: ${failures}. The caller got an error.`;
  if (r.requestedModel.includes("/")) {
    return `This request pinned ${name(last?.provider ?? null)}, so there was no fallback: ${failures}, and the caller got that error.`;
  }
  return `${failures} and there was no other provider to try, so the caller got an error.`;
}

function truncate(text: string, max = 70): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
