import express from "express";
import { z } from "zod";
import { generateApiKey } from "../lib/apiKeys.js";
import { badRequest, notFound } from "../lib/errors.js";
import type { ApiKeyRecord, KeyStore } from "../stores/keyStore.js";
import { startOfBucket, type BucketSize, type UsageBucket, type UsageStore, type UsageTotals } from "../stores/usageStore.js";

/**
 * Admin endpoints for the dashboard. Mounted under /admin behind
 * requireAdminToken (see app.ts), so every route here is already authorised.
 *
 *   GET  /admin/keys              all keys, newest first (never the hash)
 *   POST /admin/keys              create a key; the full key is in this response only
 *   POST /admin/keys/:id/revoke   revoke by id
 *   GET  /admin/usage/summary?range=7d  24h (hourly) | 7d | 30d (UTC days): totals, the
 *                                       window before for comparison, buckets, providers,
 *                                       fallback paths, top keys
 *   GET  /admin/usage/recent?limit=50   newest usage entries, with key name and prefix
 *   GET  /admin/usage/requests?limit=50&provider=&status=&key=&cache=&q=
 *                                       newest requests, each with its attempts (filters optional)
 *   GET  /admin/providers               every known provider and whether it has an API key
 */

export interface AdminDeps {
  keyStore: KeyStore;
  usageStore: UsageStore;
  /** Every provider Switchboard knows, in PROVIDER_ORDER first, and whether it is configured. */
  providers: { name: string; configured: boolean }[];
  /** For tests. */
  now?: () => Date;
}

const limit = z.number().int().positive().nullable().optional();

const CreateKeySchema = z.strictObject({
  name: z.string().trim().min(1, "name is required").max(100),
  rpmLimit: limit,
  rpdLimit: limit,
});

/** Each range is a number of buckets ending with the current one: the last 24 hours, or today and the days before it. */
const RANGES = {
  "24h": { bucket: "hour", count: 24 },
  "7d": { bucket: "day", count: 7 },
  "30d": { bucket: "day", count: 30 },
} as const satisfies Record<string, { bucket: BucketSize; count: number }>;

const SummaryQuery = z.object({ range: z.enum(["24h", "7d", "30d"]).default("7d") });
const RecentQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) });

/** An optional query parameter; an empty or blank value (an "All" choice in a form) counts as not given. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), schema.optional());

const RequestsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  provider: optional(z.string().regex(/^[a-z0-9_-]{1,40}$/, "must be a provider name or cache")),
  status: optional(z.enum(["ok", "error", "fallback"])),
  key: optional(z.uuid()),
  cache: optional(z.enum(["hit", "miss"])),
  q: optional(z.string().trim().min(1).max(128)),
});

/** Validates a body or query string, turning the first problem into a 400 that names the field. */
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const param = issue?.path.join(".") || null;
  throw badRequest(param ? `Invalid "${param}": ${issue?.message}` : `Invalid request: ${issue?.message}`, param);
}

export function adminRoutes({ keyStore, usageStore, providers, now = () => new Date() }: AdminDeps): express.Router {
  const routes = express.Router();

  routes.get("/keys", async (_req, res) => {
    res.json({ keys: await keyStore.list() });
  });

  routes.post("/keys", async (req, res) => {
    const input = parse(CreateKeySchema, req.body ?? {});
    const { key, hash, prefix } = generateApiKey();
    const record = await keyStore.create({ ...input, prefix, hash });
    res.status(201).json({ key, record });
  });

  routes.post("/keys/:id/revoke", async (req, res) => {
    // Ids only: the store also accepts prefixes, but the dashboard always has the id.
    const id = req.params.id;
    const record = z.uuid().safeParse(id).success ? await keyStore.revoke(id) : null;
    if (!record) throw notFound(`No key with id "${id}".`);
    res.json({ record });
  });

  routes.get("/usage/summary", async (req, res) => {
    const { range } = parse(SummaryQuery, req.query);
    const { bucket, count } = RANGES[range];
    const step = BUCKET_MS[bucket];
    const until = new Date(startOfBucket(now(), bucket).getTime() + step);
    const since = new Date(until.getTime() - count * step);
    const before = new Date(since.getTime() - count * step);

    const [summary, previous, keys] = await Promise.all([
      usageStore.summary({ since, until, bucket }),
      usageStore.summary({ since: before, until: since, bucket }),
      keyStore.list(),
    ]);
    const keyById = keyLookup(keys);
    res.json({
      range,
      bucket,
      since: since.toISOString(),
      until: until.toISOString(),
      totals: withCacheHitRate(summary.totals),
      previous: withCacheHitRate(previous.totals),
      byProvider: summary.byProvider,
      buckets: fillBuckets(summary.buckets, since, bucket, count),
      fallbackRoutes: summary.fallbackRoutes,
      topKeys: summary.topKeys.map(({ apiKeyId, requests }) => ({ key: keyById.get(apiKeyId) ?? null, requests })),
    });
  });

  routes.get("/usage/recent", async (req, res) => {
    const { limit } = parse(RecentQuery, req.query);
    const [rows, keys] = await Promise.all([usageStore.recent(limit), keyStore.list()]);
    const keyById = keyLookup(keys);
    res.json({ rows: rows.map((row) => ({ ...row, key: keyById.get(row.apiKeyId) ?? null })) });
  });

  routes.get("/usage/requests", async (req, res) => {
    const { key, ...filter } = parse(RequestsQuery, req.query);
    const [requests, keys] = await Promise.all([usageStore.requests({ ...filter, apiKeyId: key }), keyStore.list()]);
    const keyById = keyLookup(keys);
    res.json({ requests: requests.map((r) => ({ ...r, key: keyById.get(r.apiKeyId) ?? null })) });
  });

  routes.get("/providers", (_req, res) => {
    res.json({ providers });
  });

  return routes;
}

/** Key id -> the parts safe to show (never the hash). */
function keyLookup(keys: ApiKeyRecord[]): Map<string, { id: string; name: string; prefix: string }> {
  return new Map(keys.map((k) => [k.id, { id: k.id, name: k.name, prefix: k.prefix }]));
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const BUCKET_MS: Record<BucketSize, number> = { hour: HOUR_MS, day: DAY_MS };

function withCacheHitRate(totals: UsageTotals) {
  return { ...totals, cacheHitRate: totals.requests ? totals.cacheHits / totals.requests : 0 };
}

/** One entry per bucket from `since`, with zeros for empty ones, so charts have no gaps. */
export function fillBuckets(buckets: UsageBucket[], since: Date, bucket: BucketSize, count: number): UsageBucket[] {
  const byStart = new Map(buckets.map((b) => [b.start, b]));
  return Array.from({ length: count }, (_, i) => {
    const start = new Date(since.getTime() + i * BUCKET_MS[bucket]).toISOString();
    return byStart.get(start) ?? { start, requests: 0, cacheHits: 0, errors: 0, fallbacks: 0, avgLatencyMs: null, answeredBy: {} };
  });
}
