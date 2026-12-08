import "server-only";
import { connection } from "next/server";

/**
 * The only code that talks to Switchboard. "server-only" makes the build fail
 * if a browser component ever imports this file, so ADMIN_TOKEN cannot leak.
 */

export interface UsageSummary {
  days: number;
  since: string;
  totals: { requests: number; errors: number; cacheHits: number; cacheHitRate: number; avgLatencyMs: number | null };
  byProvider: { provider: string; answered: number; failedAttempts: number }[];
  perDay: { date: string; requests: number; cacheHits: number; errors: number }[];
}

export class SwitchboardError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "SwitchboardError";
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  // Live data: render on each request, never at build time.
  await connection();
  const base = process.env.SWITCHBOARD_URL;
  const token = process.env.ADMIN_TOKEN;
  if (!base || !token) throw new Error("Set SWITCHBOARD_URL and ADMIN_TOKEN in dashboard/.env.local");

  const res = await fetch(new URL(path, base), {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new SwitchboardError(res.status, body?.error?.message ?? `Switchboard answered ${res.status}`);
  }
  return (await res.json()) as T;
}

export function getUsageSummary(days = 7): Promise<UsageSummary> {
  return call(`/admin/usage/summary?days=${days}`);
}
