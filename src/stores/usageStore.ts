import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../db/prisma.js";
import { Prisma } from "../generated/prisma/client.js";

/**
 * The usage log: one entry per provider attempt (failed ones too), or one
 * entry for a cache hit. Entries from the same incoming request share a requestId.
 */
export interface UsageEntry {
  requestId: string;
  apiKeyId: string;
  /** Provider that handled the attempt. null for a cache hit. */
  provider: string | null;
  /** What the caller sent: an alias ("default") or a pinned name ("groq/<model>"). */
  requestedModel: string;
  /** The model actually sent to the provider (equals requestedModel on a cache hit). */
  model: string;
  latencyMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  cacheHit: boolean;
  status: "success" | "error";
  /** HTTP status from the provider, if any (a timeout has none). */
  httpStatus: number | null;
  error: string | null;
  /** Defaults to now. Only tests and seed data set it. */
  createdAt?: Date;
}

/** A stored entry, as read back. */
export interface UsageRow extends UsageEntry {
  id: string;
  createdAt: Date;
}

/** Size of the time buckets in a summary. */
export type BucketSize = "hour" | "day";

/** The time range a summary covers: entries with since <= createdAt < until, grouped into buckets. */
export interface SummaryWindow {
  since: Date;
  until: Date;
  bucket: BucketSize;
}

/**
 * Usage in a time window. A "request" is all entries sharing a requestId,
 * so a fallback from Groq to Gemini counts once:
 *   - it is a cache hit if it was served from the cache
 *   - it is an error if no attempt succeeded
 *   - it is a fallback if it tried more than one provider
 *   - its latency is the sum of its attempts (end to end)
 * Latency figures count only requests that got an answer (cache hits included).
 */
export interface UsageTotals {
  requests: number;
  errors: number;
  cacheHits: number;
  avgLatencyMs: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  /** Requests that tried more than one provider. */
  fallbacks: number;
  /** Fallbacks that still got an answer. */
  fallbacksAnswered: number;
}

/** One hour or UTC day. A request belongs to the bucket of its first entry. */
export interface UsageBucket {
  /** Start of the bucket, as an ISO time. */
  start: string;
  requests: number;
  cacheHits: number;
  errors: number;
  fallbacks: number;
  avgLatencyMs: number | null;
  /** Requests each provider answered in this bucket (cache hits and errors not included). */
  answeredBy: Record<string, number>;
}

export interface UsageSummary {
  totals: UsageTotals;
  /** Per provider: requests it answered, and attempts that failed on it. Most answered first. */
  byProvider: { provider: string; answered: number; failedAttempts: number }[];
  /** Buckets that have requests, oldest first. */
  buckets: UsageBucket[];
  /** Fallbacks by path: the first provider tried, and who answered (null = nobody). Most common first. */
  fallbackRoutes: { from: string; to: string | null; requests: number }[];
  /** The 5 keys with the most requests, most first. */
  topKeys: { apiKeyId: string; requests: number }[];
}

/** Filters for listing requests. Every filter is optional; they combine with AND. */
export interface RequestFilter {
  limit: number;
  /** Who answered: a provider name, or "cache" for cache hits. */
  provider?: string;
  /** ok = got an answer (fallbacks included), error = nobody answered, fallback = tried more than one provider. */
  status?: "ok" | "error" | "fallback";
  apiKeyId?: string;
  cache?: "hit" | "miss";
  /** Start of a request id (case-sensitive). */
  q?: string;
}

/** One incoming request: all usage entries sharing a requestId. */
export interface RequestRecord {
  requestId: string;
  apiKeyId: string;
  requestedModel: string;
  /** Time of its first entry. Entries are written when an attempt ends. */
  at: Date;
  /** Provider that answered; null for a cache hit or when nobody answered. */
  answeredBy: string | null;
  ok: boolean;
  cacheHit: boolean;
  /** Tried more than one provider. */
  fallback: boolean;
  /** End to end: the sum of its attempts. */
  latencyMs: number;
  /** Its entries, oldest first. */
  attempts: UsageRow[];
}

export interface UsageStore {
  record(entry: UsageEntry): Promise<void>;
  summary(window: SummaryWindow): Promise<UsageSummary>;
  /** The newest entries first. */
  recent(limit: number): Promise<UsageRow[]>;
  /** Requests matching the filter, newest first (by their first entry). */
  requests(filter: RequestFilter): Promise<RequestRecord[]>;
}

/** Turns a request's entries (any order) into a RequestRecord. */
function toRequestRecord(entries: UsageRow[]): RequestRecord {
  const attempts = [...entries].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const first = attempts[0]!;
  const answer = attempts.find((e) => e.status === "success");
  return {
    requestId: first.requestId,
    apiKeyId: first.apiKeyId,
    requestedModel: first.requestedModel,
    at: first.createdAt,
    answeredBy: answer?.provider ?? null,
    ok: answer !== undefined,
    cacheHit: attempts.some((e) => e.cacheHit),
    fallback: attempts.filter((e) => e.provider !== null).length > 1,
    latencyMs: attempts.reduce((n, e) => n + e.latencyMs, 0),
    attempts,
  };
}

/** Makes LIKE treat \, % and _ in the text literally (backslash is Postgres's default LIKE escape). */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function groupByRequest(rows: UsageRow[]): Map<string, UsageRow[]> {
  const groups = new Map<string, UsageRow[]>();
  for (const row of rows) groups.set(row.requestId, [...(groups.get(row.requestId) ?? []), row]);
  return groups;
}

function matches(r: RequestRecord, f: RequestFilter): boolean {
  if (f.provider === "cache" && !r.cacheHit) return false;
  if (f.provider !== undefined && f.provider !== "cache" && r.answeredBy !== f.provider) return false;
  if (f.status === "ok" && !r.ok) return false;
  if (f.status === "error" && r.ok) return false;
  if (f.status === "fallback" && !r.fallback) return false;
  if (f.apiKeyId !== undefined && r.apiKeyId !== f.apiKeyId) return false;
  if (f.cache === "hit" && !r.cacheHit) return false;
  if (f.cache === "miss" && r.cacheHit) return false;
  if (f.q !== undefined && !r.requestId.startsWith(f.q)) return false;
  return true;
}

/** Newest first; equal times by request id, descending. */
function newestFirst(a: { at: Date; requestId: string }, b: { at: Date; requestId: string }): number {
  return b.at.getTime() - a.at.getTime() || (a.requestId < b.requestId ? 1 : a.requestId > b.requestId ? -1 : 0);
}

export const TOP_KEYS = 5;

/**
 * Requests counted per (bucket, provider that answered). Both stores produce
 * these rows, and buildSummary turns them into buckets and totals, so the two
 * stores always count the same way.
 */
interface RequestGroup {
  start: string;
  /** null for cache hits and for requests nobody answered. */
  answeredBy: string | null;
  requests: number;
  cacheHits: number;
  errors: number;
  fallbacks: number;
  fallbacksAnswered: number;
  answered: number;
  latencySum: number | null;
  minLatency: number | null;
  maxLatency: number | null;
}

function buildSummary(
  groups: RequestGroup[],
  rest: Pick<UsageSummary, "byProvider" | "fallbackRoutes" | "topKeys">,
): UsageSummary {
  const buckets = new Map<string, UsageBucket & { answered: number; latencySum: number }>();
  const totals: UsageTotals = {
    requests: 0,
    errors: 0,
    cacheHits: 0,
    avgLatencyMs: null,
    minLatencyMs: null,
    maxLatencyMs: null,
    fallbacks: 0,
    fallbacksAnswered: 0,
  };
  let answered = 0;
  let latencySum = 0;

  for (const g of groups) {
    const b = buckets.get(g.start) ?? {
      start: g.start,
      requests: 0,
      cacheHits: 0,
      errors: 0,
      fallbacks: 0,
      avgLatencyMs: null,
      answeredBy: {},
      answered: 0,
      latencySum: 0,
    };
    b.requests += g.requests;
    b.cacheHits += g.cacheHits;
    b.errors += g.errors;
    b.fallbacks += g.fallbacks;
    b.answered += g.answered;
    b.latencySum += g.latencySum ?? 0;
    if (g.answeredBy !== null) b.answeredBy[g.answeredBy] = (b.answeredBy[g.answeredBy] ?? 0) + g.requests;
    buckets.set(g.start, b);

    totals.requests += g.requests;
    totals.errors += g.errors;
    totals.cacheHits += g.cacheHits;
    totals.fallbacks += g.fallbacks;
    totals.fallbacksAnswered += g.fallbacksAnswered;
    answered += g.answered;
    latencySum += g.latencySum ?? 0;
    if (g.minLatency !== null) totals.minLatencyMs = Math.min(totals.minLatencyMs ?? Infinity, g.minLatency);
    if (g.maxLatency !== null) totals.maxLatencyMs = Math.max(totals.maxLatencyMs ?? -Infinity, g.maxLatency);
  }
  totals.avgLatencyMs = answered ? Math.round(latencySum / answered) : null;

  return {
    totals,
    byProvider: rest.byProvider,
    buckets: [...buckets.values()]
      .sort((a, b) => a.start.localeCompare(b.start))
      .map(({ answered: n, latencySum: sum, ...bucket }) => ({ ...bucket, avgLatencyMs: n ? Math.round(sum / n) : null })),
    fallbackRoutes: rest.fallbackRoutes,
    topKeys: rest.topKeys,
  };
}

/** Start of the hour or UTC day that `date` falls in. */
export function startOfBucket(date: Date, bucket: BucketSize): Date {
  const d = new Date(date);
  if (bucket === "day") d.setUTCHours(0, 0, 0, 0);
  else d.setUTCMinutes(0, 0, 0);
  return d;
}

// Provider error messages can be long; keep the log readable and bounded.
const MAX_ERROR_LENGTH = 1_000;

export function truncateError(error: string | null): string | null {
  if (error === null || error.length <= MAX_ERROR_LENGTH) return error;
  return `${error.slice(0, MAX_ERROR_LENGTH - 1)}…`;
}

export class PrismaUsageStore implements UsageStore {
  constructor(private readonly prisma: PrismaClient) {}

  async record(entry: UsageEntry): Promise<void> {
    await this.prisma.usageLog.create({
      data: { ...entry, latencyMs: Math.round(entry.latencyMs), error: truncateError(entry.error) },
      select: { id: true },
    });
  }

  async summary({ since, until, bucket }: SummaryWindow): Promise<UsageSummary> {
    // Timestamps are stored as UTC without a zone, so compare and group in UTC.
    const from = since.toISOString();
    const to = until.toISOString();
    // One row per request (all entries sharing a requestId) in the window.
    const requests = Prisma.sql`
      requests AS (
        SELECT "requestId",
               min("createdAt")                                    AS at,
               bool_or("cacheHit")                                 AS cache_hit,
               bool_or(status = 'success')                         AS ok,
               sum("latencyMs")                                    AS latency,
               count(provider)                                     AS attempts,
               (array_agg(provider ORDER BY "createdAt") FILTER (WHERE provider IS NOT NULL))[1] AS first_provider,
               max(provider) FILTER (WHERE status = 'success')     AS answered_by
        FROM "UsageLog"
        WHERE "createdAt" >= ${from}::timestamp AND "createdAt" < ${to}::timestamp
        GROUP BY "requestId"
      )`;

    const [groups, byProvider, fallbackRoutes, topKeys] = await Promise.all([
      this.prisma.$queryRaw<RequestGroup[]>`
        WITH ${requests}
        SELECT to_char(date_trunc(${bucket}, at), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS start,
               answered_by                                                 AS "answeredBy",
               count(*)::int                                               AS requests,
               (count(*) FILTER (WHERE cache_hit))::int                    AS "cacheHits",
               (count(*) FILTER (WHERE NOT ok))::int                       AS errors,
               (count(*) FILTER (WHERE attempts > 1))::int                 AS fallbacks,
               (count(*) FILTER (WHERE attempts > 1 AND ok))::int          AS "fallbacksAnswered",
               (count(*) FILTER (WHERE ok))::int                           AS answered,
               (sum(latency) FILTER (WHERE ok))::float8                    AS "latencySum",
               (min(latency) FILTER (WHERE ok))::int                       AS "minLatency",
               (max(latency) FILTER (WHERE ok))::int                       AS "maxLatency"
        FROM requests
        GROUP BY 1, 2`,
      this.prisma.$queryRaw<UsageSummary["byProvider"]>`
        SELECT provider,
               (count(*) FILTER (WHERE status = 'success'))::int AS answered,
               (count(*) FILTER (WHERE status = 'error'))::int   AS "failedAttempts"
        FROM "UsageLog"
        WHERE "createdAt" >= ${from}::timestamp AND "createdAt" < ${to}::timestamp AND provider IS NOT NULL
        GROUP BY provider
        ORDER BY answered DESC, provider`,
      this.prisma.$queryRaw<UsageSummary["fallbackRoutes"]>`
        WITH ${requests}
        SELECT first_provider AS "from", answered_by AS "to", count(*)::int AS requests
        FROM requests
        WHERE attempts > 1
        GROUP BY 1, 2
        ORDER BY requests DESC, 1, 2 NULLS LAST`,
      this.prisma.$queryRaw<UsageSummary["topKeys"]>`
        SELECT "apiKeyId"::text AS "apiKeyId", count(DISTINCT "requestId")::int AS requests
        FROM "UsageLog"
        WHERE "createdAt" >= ${from}::timestamp AND "createdAt" < ${to}::timestamp
        GROUP BY 1
        ORDER BY requests DESC, 1
        LIMIT ${TOP_KEYS}`,
    ]);

    return buildSummary(groups, { byProvider, fallbackRoutes, topKeys });
  }

  recent(limit: number): Promise<UsageRow[]> {
    return this.prisma.usageLog.findMany({ orderBy: { createdAt: "desc" }, take: limit });
  }

  async requests(f: RequestFilter): Promise<RequestRecord[]> {
    // 1. Find the matching request ids, filtering on per-request facts.
    const where: Prisma.Sql[] = [];
    if (f.provider === "cache") where.push(Prisma.sql`cache_hit`);
    else if (f.provider !== undefined) where.push(Prisma.sql`answered_by = ${f.provider}`);
    if (f.status === "ok") where.push(Prisma.sql`ok`);
    if (f.status === "error") where.push(Prisma.sql`NOT ok`);
    if (f.status === "fallback") where.push(Prisma.sql`attempts > 1`);
    if (f.apiKeyId !== undefined) where.push(Prisma.sql`api_key_id = ${f.apiKeyId}::uuid`);
    if (f.cache === "hit") where.push(Prisma.sql`cache_hit`);
    if (f.cache === "miss") where.push(Prisma.sql`NOT cache_hit`);
    // A prefix match, with LIKE's wildcards in the search text taken literally.
    const prefix = f.q === undefined ? Prisma.empty : Prisma.sql`WHERE "requestId" LIKE ${`${escapeLike(f.q)}%`}`;

    const ids = await this.prisma.$queryRaw<{ requestId: string }[]>`
      WITH requests AS (
        SELECT "requestId",
               min("createdAt")                                AS at,
               (array_agg("apiKeyId"))[1]                      AS api_key_id,
               bool_or("cacheHit")                             AS cache_hit,
               bool_or(status = 'success')                     AS ok,
               count(provider)                                 AS attempts,
               max(provider) FILTER (WHERE status = 'success') AS answered_by
        FROM "UsageLog"
        ${prefix}
        GROUP BY "requestId"
      )
      SELECT "requestId"
      FROM requests
      ${where.length ? Prisma.sql`WHERE ${Prisma.join(where, " AND ")}` : Prisma.empty}
      ORDER BY at DESC, "requestId" DESC
      LIMIT ${f.limit}`;
    if (ids.length === 0) return [];

    // 2. Load their entries and group them.
    const rows = await this.prisma.usageLog.findMany({ where: { requestId: { in: ids.map((r) => r.requestId) } } });
    const byRequest = groupByRequest(rows);
    return ids.map(({ requestId }) => toRequestRecord(byRequest.get(requestId) ?? [])).sort(newestFirst);
  }
}

/** In-memory version for tests: entries are kept in an array you can inspect. */
export class MemoryUsageStore implements UsageStore {
  readonly entries: UsageRow[] = [];

  async record(entry: UsageEntry): Promise<void> {
    this.entries.push({
      ...entry,
      id: randomUUID(),
      createdAt: entry.createdAt ?? new Date(),
      latencyMs: Math.round(entry.latencyMs),
      error: truncateError(entry.error),
    });
  }

  async summary({ since, until, bucket }: SummaryWindow): Promise<UsageSummary> {
    const inRange = this.entries.filter((e) => e.createdAt >= since && e.createdAt < until);

    // One record per request, like the "requests" CTE in PrismaUsageStore.
    interface Request {
      at: Date;
      apiKeyId: string;
      cacheHit: boolean;
      ok: boolean;
      latency: number;
      attempts: number;
      firstProvider: { at: Date; name: string } | null;
      answeredBy: string | null;
    }
    const requests = new Map<string, Request>();
    for (const e of inRange) {
      const r = requests.get(e.requestId) ?? {
        at: e.createdAt,
        apiKeyId: e.apiKeyId,
        cacheHit: false,
        ok: false,
        latency: 0,
        attempts: 0,
        firstProvider: null,
        answeredBy: null,
      };
      if (e.createdAt < r.at) r.at = e.createdAt;
      r.cacheHit ||= e.cacheHit;
      r.ok ||= e.status === "success";
      r.latency += e.latencyMs;
      if (e.provider !== null) {
        r.attempts += 1;
        if (!r.firstProvider || e.createdAt < r.firstProvider.at) r.firstProvider = { at: e.createdAt, name: e.provider };
        if (e.status === "success") r.answeredBy = e.provider;
      }
      requests.set(e.requestId, r);
    }

    const groups = new Map<string, RequestGroup>();
    const routes = new Map<string, UsageSummary["fallbackRoutes"][number]>();
    const perKey = new Map<string, number>();
    for (const r of requests.values()) {
      const start = startOfBucket(r.at, bucket).toISOString();
      const id = `${start}|${r.answeredBy ?? ""}`;
      const g = groups.get(id) ?? {
        start,
        answeredBy: r.answeredBy,
        requests: 0,
        cacheHits: 0,
        errors: 0,
        fallbacks: 0,
        fallbacksAnswered: 0,
        answered: 0,
        latencySum: null,
        minLatency: null,
        maxLatency: null,
      };
      const fallback = r.attempts > 1;
      g.requests += 1;
      if (r.cacheHit) g.cacheHits += 1;
      if (!r.ok) g.errors += 1;
      if (fallback) g.fallbacks += 1;
      if (fallback && r.ok) g.fallbacksAnswered += 1;
      if (r.ok) {
        g.answered += 1;
        g.latencySum = (g.latencySum ?? 0) + r.latency;
        g.minLatency = Math.min(g.minLatency ?? Infinity, r.latency);
        g.maxLatency = Math.max(g.maxLatency ?? -Infinity, r.latency);
      }
      groups.set(id, g);

      if (fallback && r.firstProvider) {
        const routeId = `${r.firstProvider.name}|${r.answeredBy ?? ""}`;
        const route = routes.get(routeId) ?? { from: r.firstProvider.name, to: r.answeredBy, requests: 0 };
        route.requests += 1;
        routes.set(routeId, route);
      }
      perKey.set(r.apiKeyId, (perKey.get(r.apiKeyId) ?? 0) + 1);
    }

    const byProvider = new Map<string, UsageSummary["byProvider"][number]>();
    for (const e of inRange) {
      if (e.provider === null) continue;
      const p = byProvider.get(e.provider) ?? { provider: e.provider, answered: 0, failedAttempts: 0 };
      if (e.status === "success") p.answered += 1;
      else p.failedAttempts += 1;
      byProvider.set(e.provider, p);
    }

    return buildSummary([...groups.values()], {
      byProvider: [...byProvider.values()].sort((a, b) => b.answered - a.answered || a.provider.localeCompare(b.provider)),
      fallbackRoutes: [...routes.values()].sort(
        (a, b) =>
          b.requests - a.requests ||
          a.from.localeCompare(b.from) ||
          (a.to === null ? 1 : 0) - (b.to === null ? 1 : 0) ||
          (a.to ?? "").localeCompare(b.to ?? ""),
      ),
      topKeys: [...perKey]
        .map(([apiKeyId, requests]) => ({ apiKeyId, requests }))
        .sort((a, b) => b.requests - a.requests || (a.apiKeyId < b.apiKeyId ? -1 : a.apiKeyId > b.apiKeyId ? 1 : 0))
        .slice(0, TOP_KEYS),
    });
  }

  async requests(f: RequestFilter): Promise<RequestRecord[]> {
    return [...groupByRequest(this.entries).values()]
      .map(toRequestRecord)
      .filter((r) => matches(r, f))
      .sort(newestFirst)
      .slice(0, f.limit);
  }

  async recent(limit: number): Promise<UsageRow[]> {
    // Newest first; among equal timestamps, the later insert first.
    return this.entries
      .map((e, i) => ({ e, i }))
      .sort((a, b) => b.e.createdAt.getTime() - a.e.createdAt.getTime() || b.i - a.i)
      .slice(0, limit)
      .map(({ e }) => e);
  }
}
