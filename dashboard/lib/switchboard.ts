import "server-only";
import { connection } from "next/server";

/**
 * The only code that talks to Switchboard. "server-only" makes the build fail
 * if a browser component ever imports this file, so ADMIN_TOKEN cannot leak.
 */

export type Range = "24h" | "7d" | "30d";

export interface UsageTotals {
  requests: number;
  errors: number;
  cacheHits: number;
  cacheHitRate: number;
  avgLatencyMs: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  /** Requests that tried more than one provider. */
  fallbacks: number;
  fallbacksAnswered: number;
}

/** One hour (24h range) or one UTC day. */
export interface UsageBucket {
  start: string;
  requests: number;
  cacheHits: number;
  errors: number;
  fallbacks: number;
  avgLatencyMs: number | null;
  answeredBy: Record<string, number>;
}

export interface UsageSummary {
  range: Range;
  bucket: "hour" | "day";
  since: string;
  until: string;
  totals: UsageTotals;
  /** The same-length window just before, for "vs previous". */
  previous: UsageTotals;
  byProvider: { provider: string; answered: number; failedAttempts: number }[];
  buckets: UsageBucket[];
  fallbackRoutes: { from: string; to: string | null; requests: number }[];
  topKeys: { key: { id: string; name: string; prefix: string } | null; requests: number }[];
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

export function getUsageSummary(range: Range = "7d"): Promise<UsageSummary> {
  return call(`/admin/usage/summary?range=${range}`);
}

export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  rpmLimit: number | null;
  rpdLimit: number | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export async function listKeys(): Promise<ApiKey[]> {
  return (await call<{ keys: ApiKey[] }>("/admin/keys")).keys;
}

/** Returns the full key: the only time it is ever available. */
export function createKey(input: { name: string; rpmLimit?: number; rpdLimit?: number }): Promise<{ key: string; record: ApiKey }> {
  return call("/admin/keys", { method: "POST", body: JSON.stringify(input) });
}

export async function revokeKey(id: string): Promise<ApiKey> {
  return (await call<{ record: ApiKey }>(`/admin/keys/${encodeURIComponent(id)}/revoke`, { method: "POST" })).record;
}

/** One usage entry: a provider attempt, or a cache hit. Written when the attempt ends. */
export interface RequestAttempt {
  id: string;
  createdAt: string;
  /** null for a cache hit. */
  provider: string | null;
  model: string;
  status: "success" | "error";
  httpStatus: number | null;
  latencyMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  cacheHit: boolean;
  /** e.g. "timeout: timed out after 15000 ms" or "503: Service Unavailable". */
  error: string | null;
}

/** One incoming request with its attempts, oldest first. */
export interface RequestRecord {
  requestId: string;
  requestedModel: string;
  /** Time of its first entry. */
  at: string;
  answeredBy: string | null;
  ok: boolean;
  cacheHit: boolean;
  fallback: boolean;
  latencyMs: number;
  attempts: RequestAttempt[];
  key: { id: string; name: string; prefix: string } | null;
}

export interface RequestFilters {
  provider?: string;
  status?: string;
  key?: string;
  cache?: string;
  q?: string;
}

/** The newest requests matching the filters (empty filters are left out). */
export async function getRequests(filters: RequestFilters, limit = 50): Promise<RequestRecord[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  for (const [name, value] of Object.entries(filters)) if (value) params.set(name, value);
  return (await call<{ requests: RequestRecord[] }>(`/admin/usage/requests?${params}`)).requests;
}

/** Every provider Switchboard knows, in PROVIDER_ORDER first, and whether it has an API key. */
export async function getProviders(): Promise<{ name: string; configured: boolean }[]> {
  return (await call<{ providers: { name: string; configured: boolean }[] }>("/admin/providers")).providers;
}

/** Where apps reach Switchboard, for the example curl command. */
export function switchboardUrl(): string {
  return (process.env.SWITCHBOARD_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}
