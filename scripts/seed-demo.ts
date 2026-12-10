import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { modelAliases } from "../src/config/models.js";
import { createPrisma } from "../src/db/prisma.js";
import { generateApiKey } from "../src/lib/apiKeys.js";
import type { UsageEntry } from "../src/stores/usageStore.js";

/**
 * Fills an EMPTY local database with realistic-looking demo usage, so the
 * dashboard can be tried and screenshotted without calling any AI provider.
 * For development only.
 *
 *   npm run seed:demo -- --yes            30 days of usage for 3 demo keys
 *   npm run seed:demo -- --yes --days 7
 *
 * Safety: it needs --yes, only talks to a database on localhost, and refuses
 * to run if the database already has any keys. Point DATABASE_URL at a
 * throwaway database, not one you care about.
 */

const USAGE = `Usage:
  seed:demo --yes [--days N]   Write demo keys and N days of usage (default 30, max 90)
                               into an empty database on localhost`;

/** The demo keys and their share of the traffic. */
export const DEMO_KEYS = [
  { name: "relay-app", share: 0.55 },
  { name: "ask-prod", share: 0.3 },
  { name: "test-key", share: 0.15 },
] as const;

/** Small, fast, seedable random numbers (mulberry32), so the same seed gives the same data. */
export function randomGenerator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const TIMEOUT_MS = 15_000;
// Busier during the (UTC) working day, quiet at night.
const HOUR_WEIGHTS = [1, 1, 1, 1, 1, 2, 3, 5, 7, 8, 8, 8, 7, 8, 8, 8, 7, 6, 5, 4, 3, 2, 2, 1];

interface Options {
  /** Usage ends here. */
  now: Date;
  days: number;
  /** One id per DEMO_KEYS entry, in the same order. */
  keyIds: readonly string[];
  seed?: number;
}

/**
 * The usage log entries for `days` days up to `now`, oldest first. Like the
 * real gateway, each attempt is written when it ends, and attempts of one
 * request share a requestId:
 *   - about 4 in 10 requests are cache hits
 *   - most others are answered by Groq; some fall back to Gemini after a
 *     timeout, 503 or 429, and a few fail on both
 *   - pinned requests ("groq/...") go to Groq only, and sometimes get a 429
 */
export function generateDemoUsage({ now, days, keyIds, seed = 42 }: Options): UsageEntry[] {
  const random = randomGenerator(seed);
  const between = (min: number, max: number) => Math.round(min + random() * (max - min));
  const chance = (p: number) => random() < p;
  const pick = <T>(items: readonly T[], weights: readonly number[]): T => {
    let r = random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < items.length; i++) {
      r -= weights[i]!;
      if (r < 0) return items[i]!;
    }
    return items.at(-1)!;
  };
  const uuid = () => {
    const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16)).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${"89ab"[Math.floor(random() * 4)]}${hex.slice(17, 20)}-${hex.slice(20)}`;
  };

  const end = now.getTime();
  const firstDay = Math.floor(end / DAY) * DAY - (days - 1) * DAY;
  const starts: number[] = [];
  for (let d = 0; d < days; d++) {
    // Traffic grows a little over the period, with day-to-day noise.
    const count = Math.round((45 + 40 * (d / Math.max(1, days - 1))) * (0.75 + random() * 0.5));
    for (let i = 0; i < count; i++) {
      const hour = pick(HOUR_WEIGHTS.map((_, h) => h), HOUR_WEIGHTS);
      const at = firstDay + d * DAY + hour * HOUR + Math.floor(random() * HOUR);
      if (at < end - 20_000) starts.push(at);
    }
  }
  starts.sort((a, b) => a - b);

  const entries: UsageEntry[] = [];
  for (const start of starts) {
    const keyIndex = pick([0, 1, 2], DEMO_KEYS.map((k) => k.share));
    const apiKeyId = keyIds[keyIndex]!;
    // The test key mostly pins a model; the apps mostly use aliases.
    const requestedModel =
      keyIndex === 2 && chance(0.6) ? "groq/llama-3.1-8b-instant" : pick(["default", "fast"], [3, 1]);
    const requestId = uuid();
    let clock = start;
    const attempt = (fields: Omit<UsageEntry, "requestId" | "apiKeyId" | "requestedModel" | "createdAt">) => {
      clock += fields.latencyMs;
      entries.push({ requestId, apiKeyId, requestedModel, createdAt: new Date(clock), ...fields });
    };
    const answer = (provider: string, model: string, latencyMs: number) =>
      attempt({
        provider,
        model,
        latencyMs,
        promptTokens: between(20, 400),
        completionTokens: between(30, 600),
        cacheHit: false,
        status: "success",
        httpStatus: 200,
        error: null,
      });
    const fail = (provider: string, model: string, kind: "timeout" | 503 | 429) =>
      attempt({
        provider,
        model,
        latencyMs: kind === "timeout" ? TIMEOUT_MS + between(0, 15) : between(60, 400),
        promptTokens: null,
        completionTokens: null,
        cacheHit: false,
        status: "error",
        httpStatus: kind === "timeout" ? null : kind,
        error:
          kind === "timeout"
            ? `timeout: timed out after ${TIMEOUT_MS} ms`
            : kind === 503
              ? "503: Service Unavailable"
              : "429: Rate limit reached for requests",
      });

    if (chance(0.4)) {
      attempt({
        provider: null,
        model: requestedModel,
        latencyMs: between(4, 25),
        promptTokens: null,
        completionTokens: null,
        cacheHit: true,
        status: "success",
        httpStatus: 200,
        error: null,
      });
      continue;
    }

    if (requestedModel.startsWith("groq/")) {
      const model = requestedModel.slice("groq/".length);
      if (chance(0.08)) fail("groq", model, 429);
      else answer("groq", model, between(150, 500));
      continue;
    }

    const alias = modelAliases[requestedModel]!;
    if (!chance(0.1)) {
      answer("groq", alias["groq"]!, between(250, 950));
      continue;
    }
    fail("groq", alias["groq"]!, pick(["timeout", 503, 429] as const, [4, 4, 2]));
    if (chance(0.9)) answer("gemini", alias["gemini"]!, between(550, 1_500));
    else fail("gemini", alias["gemini"]!, 503);
  }
  // Requests overlap (a 15 s timeout outlasts the next request), so order by when each entry was written.
  return entries.sort((a, b) => a.createdAt!.getTime() - b.createdAt!.getTime());
}

/** Returns an error message, or null if this URL points at a database on this machine. */
export function checkLocalDatabaseUrl(url: string | undefined): string | null {
  if (!url) return "DATABASE_URL is not set.";
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return "DATABASE_URL is not a valid URL.";
  }
  if (!["localhost", "127.0.0.1", "[::1]", "::1"].includes(host)) {
    return `Refusing to seed a database on "${host}": demo data only goes into a database on localhost.`;
  }
  return null;
}

/** Reads the command line. Returns the settings, or an error to print. */
export function parseSeedArgs(argv: string[]): { days: number } | { error: string } {
  let values: { yes?: boolean; days?: string };
  try {
    ({ values } = parseArgs({ args: argv, options: { yes: { type: "boolean" }, days: { type: "string" } }, strict: true }));
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
  if (!values.yes) return { error: "This writes demo data. Run it with --yes against a throwaway database." };
  const days = values.days === undefined ? 30 : Number(values.days);
  if (!Number.isInteger(days) || days < 1 || days > 90) return { error: "--days must be a whole number from 1 to 90." };
  return { days };
}

async function main(): Promise<void> {
  const args = parseSeedArgs(process.argv.slice(2));
  const urlError = "error" in args ? null : checkLocalDatabaseUrl(process.env["DATABASE_URL"]);
  if ("error" in args || urlError) {
    console.error(`Error: ${"error" in args ? args.error : urlError}`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  const prisma = createPrisma(process.env["DATABASE_URL"]!);
  try {
    if ((await prisma.apiKey.count()) > 0) {
      console.error("Error: this database already has keys. Demo data only goes into an empty database.");
      process.exitCode = 1;
      return;
    }
    const now = new Date();
    const createdAt = new Date(now.getTime() - (args.days + 1) * DAY);
    const keys = [];
    for (const { name } of DEMO_KEYS) {
      // The full key is thrown away: nobody needs to call the gateway with it.
      const { prefix, hash } = generateApiKey();
      keys.push(await prisma.apiKey.create({ data: { name, prefix, hash, createdAt }, select: { id: true, prefix: true } }));
    }

    const entries = generateDemoUsage({ now, days: args.days, keyIds: keys.map((k) => k.id), seed: now.getTime() % 100_000 });
    for (let i = 0; i < entries.length; i += 1_000) {
      await prisma.usageLog.createMany({ data: entries.slice(i, i + 1_000) });
    }
    for (const key of keys) {
      const last = entries.findLast((e) => e.apiKeyId === key.id);
      if (last) await prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: last.createdAt! } });
    }

    const requests = new Set(entries.map((e) => e.requestId)).size;
    console.log(`Created ${keys.length} demo keys (${keys.map((k) => k.prefix).join(", ")})`);
    console.log(`Wrote ${entries.length} usage entries for ${requests} requests over ${args.days} days.`);
  } finally {
    await prisma.$disconnect();
  }
}

// Run only when executed directly (not when a test imports this file).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
