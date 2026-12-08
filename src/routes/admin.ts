import express from "express";
import { z } from "zod";
import { generateApiKey } from "../lib/apiKeys.js";
import { badRequest, notFound } from "../lib/errors.js";
import type { KeyStore } from "../stores/keyStore.js";
import type { UsageStore, UsageSummary } from "../stores/usageStore.js";

/**
 * Admin endpoints for the dashboard. Mounted under /admin behind
 * requireAdminToken (see app.ts), so every route here is already authorised.
 *
 *   GET  /admin/keys              all keys, newest first (never the hash)
 *   POST /admin/keys              create a key; the full key is in this response only
 *   POST /admin/keys/:id/revoke   revoke by id
 *   GET  /admin/usage/summary?days=7   totals, by provider, per day (UTC days)
 *   GET  /admin/usage/recent?limit=50  newest usage entries, with key name and prefix
 */

export interface AdminDeps {
  keyStore: KeyStore;
  usageStore: UsageStore;
  /** For tests. */
  now?: () => Date;
}

const limit = z.number().int().positive().nullable().optional();

const CreateKeySchema = z.strictObject({
  name: z.string().trim().min(1, "name is required").max(100),
  rpmLimit: limit,
  rpdLimit: limit,
});

const SummaryQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(7) });
const RecentQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) });

/** Validates a body or query string, turning the first problem into a 400 that names the field. */
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const param = issue?.path.join(".") || null;
  throw badRequest(param ? `Invalid "${param}": ${issue?.message}` : `Invalid request: ${issue?.message}`, param);
}

export function adminRoutes({ keyStore, usageStore, now = () => new Date() }: AdminDeps): express.Router {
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
    const { days } = parse(SummaryQuery, req.query);
    // "Last 7 days" = today (UTC) and the 6 full days before it.
    const today = startOfUtcDay(now());
    const since = new Date(today.getTime() - (days - 1) * DAY_MS);
    const summary = await usageStore.summary(since);
    const { requests, cacheHits } = summary.totals;
    res.json({
      days,
      since: since.toISOString(),
      totals: { ...summary.totals, cacheHitRate: requests ? cacheHits / requests : 0 },
      byProvider: summary.byProvider,
      perDay: fillDays(summary.perDay, since, days),
    });
  });

  routes.get("/usage/recent", async (req, res) => {
    const { limit } = parse(RecentQuery, req.query);
    const [rows, keys] = await Promise.all([usageStore.recent(limit), keyStore.list()]);
    const keyById = new Map(keys.map((k) => [k.id, { id: k.id, name: k.name, prefix: k.prefix }]));
    res.json({ rows: rows.map((row) => ({ ...row, key: keyById.get(row.apiKeyId) ?? null })) });
  });

  return routes;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** One entry per day from `since`, with zeros for days that had no requests, so charts have no gaps. */
export function fillDays(perDay: UsageSummary["perDay"], since: Date, days: number): UsageSummary["perDay"] {
  const byDate = new Map(perDay.map((d) => [d.date, d]));
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(since.getTime() + i * DAY_MS).toISOString().slice(0, 10);
    return byDate.get(date) ?? { date, requests: 0, cacheHits: 0, errors: 0 };
  });
}
