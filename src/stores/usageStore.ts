import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../db/prisma.js";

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

/**
 * Usage since a point in time. A "request" is all entries sharing a requestId,
 * so a fallback from Groq to Gemini counts once:
 *   - it is a cache hit if it was served from the cache
 *   - it is an error if no attempt succeeded
 *   - its latency is the sum of its attempts (end to end)
 */
export interface UsageSummary {
  totals: { requests: number; errors: number; cacheHits: number; avgLatencyMs: number | null };
  /** Per provider: requests it answered, and attempts that failed on it. Most answered first. */
  byProvider: { provider: string; answered: number; failedAttempts: number }[];
  /** One entry per UTC day that has requests (YYYY-MM-DD), oldest first. A request belongs to the day of its first entry. */
  perDay: { date: string; requests: number; cacheHits: number; errors: number }[];
}

export interface UsageStore {
  record(entry: UsageEntry): Promise<void>;
  /** Average latency counts only requests that got an answer. */
  summary(since: Date): Promise<UsageSummary>;
  /** The newest entries first. */
  recent(limit: number): Promise<UsageRow[]>;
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

  async summary(since: Date): Promise<UsageSummary> {
    // Timestamps are stored as UTC without a zone, so compare and group in UTC.
    const sinceUtc = since.toISOString();
    const days = await this.prisma.$queryRaw<
      { date: string; requests: number; cacheHits: number; errors: number; answered: number; latencySum: number | null }[]
    >`
      WITH requests AS (
        SELECT "requestId",
               min("createdAt")           AS at,
               bool_or("cacheHit")        AS cache_hit,
               bool_or(status = 'success') AS ok,
               sum("latencyMs")           AS latency
        FROM "UsageLog"
        WHERE "createdAt" >= ${sinceUtc}::timestamp
        GROUP BY "requestId"
      )
      SELECT to_char(at, 'YYYY-MM-DD')                    AS date,
             count(*)::int                                 AS requests,
             (count(*) FILTER (WHERE cache_hit))::int      AS "cacheHits",
             (count(*) FILTER (WHERE NOT ok))::int         AS errors,
             (count(*) FILTER (WHERE ok))::int             AS answered,
             (sum(latency) FILTER (WHERE ok))::float8      AS "latencySum"
      FROM requests
      GROUP BY 1
      ORDER BY 1`;

    const byProvider = await this.prisma.$queryRaw<UsageSummary["byProvider"]>`
      SELECT provider,
             (count(*) FILTER (WHERE status = 'success'))::int AS answered,
             (count(*) FILTER (WHERE status = 'error'))::int   AS "failedAttempts"
      FROM "UsageLog"
      WHERE "createdAt" >= ${sinceUtc}::timestamp AND provider IS NOT NULL
      GROUP BY provider
      ORDER BY answered DESC, provider`;

    const answered = days.reduce((n, d) => n + d.answered, 0);
    const latencySum = days.reduce((n, d) => n + (d.latencySum ?? 0), 0);
    return {
      totals: {
        requests: days.reduce((n, d) => n + d.requests, 0),
        errors: days.reduce((n, d) => n + d.errors, 0),
        cacheHits: days.reduce((n, d) => n + d.cacheHits, 0),
        avgLatencyMs: answered ? Math.round(latencySum / answered) : null,
      },
      byProvider,
      perDay: days.map(({ date, requests, cacheHits, errors }) => ({ date, requests, cacheHits, errors })),
    };
  }

  recent(limit: number): Promise<UsageRow[]> {
    return this.prisma.usageLog.findMany({ orderBy: { createdAt: "desc" }, take: limit });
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

  async summary(since: Date): Promise<UsageSummary> {
    const inRange = this.entries.filter((e) => e.createdAt >= since);

    const requests = new Map<string, { at: Date; cacheHit: boolean; ok: boolean; latency: number }>();
    for (const e of inRange) {
      const r = requests.get(e.requestId) ?? { at: e.createdAt, cacheHit: false, ok: false, latency: 0 };
      if (e.createdAt < r.at) r.at = e.createdAt;
      r.cacheHit ||= e.cacheHit;
      r.ok ||= e.status === "success";
      r.latency += e.latencyMs;
      requests.set(e.requestId, r);
    }

    const perDay = new Map<string, UsageSummary["perDay"][number]>();
    let answered = 0;
    let latencySum = 0;
    for (const r of requests.values()) {
      const date = r.at.toISOString().slice(0, 10);
      const day = perDay.get(date) ?? { date, requests: 0, cacheHits: 0, errors: 0 };
      day.requests += 1;
      if (r.cacheHit) day.cacheHits += 1;
      if (!r.ok) day.errors += 1;
      perDay.set(date, day);
      if (r.ok) {
        answered += 1;
        latencySum += r.latency;
      }
    }

    const byProvider = new Map<string, UsageSummary["byProvider"][number]>();
    for (const e of inRange) {
      if (e.provider === null) continue;
      const p = byProvider.get(e.provider) ?? { provider: e.provider, answered: 0, failedAttempts: 0 };
      if (e.status === "success") p.answered += 1;
      else p.failedAttempts += 1;
      byProvider.set(e.provider, p);
    }

    const days = [...perDay.values()].sort((a, b) => a.date.localeCompare(b.date));
    return {
      totals: {
        requests: requests.size,
        errors: days.reduce((n, d) => n + d.errors, 0),
        cacheHits: days.reduce((n, d) => n + d.cacheHits, 0),
        avgLatencyMs: answered ? Math.round(latencySum / answered) : null,
      },
      byProvider: [...byProvider.values()].sort((a, b) => b.answered - a.answered || a.provider.localeCompare(b.provider)),
      perDay: days,
    };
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
