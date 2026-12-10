import { z } from "zod";

/**
 * Reads settings from environment variables, checks them, and turns them into
 * one typed `Config` object. If anything is missing or invalid, it throws at
 * startup with a clear list of problems, instead of failing later mid-request.
 */

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);

/**
 * Upstash only accepts TLS connections. With redis:// the connection fails
 * later with unclear errors (and Redis is fail-open, so the API would run with
 * no rate limits or cache), so this is caught at startup instead.
 */
function isPlainUpstashUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "redis:" && url.hostname.toLowerCase().endsWith(".upstash.io");
  } catch {
    return false; // not a URL at all: z.url() reports that
  }
}

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: positiveInt(3000),
  TRUST_PROXY: z.enum(["true", "false"]).default("false"),
  DATABASE_URL: z.url({ message: "DATABASE_URL must be a URL like postgresql://user:pass@host:5432/db" }),
  // For a hosted database signed by its own CA (e.g. Supabase). Empty or unset = not used.
  DATABASE_CA_CERT: z
    .string()
    .refine((v) => v.trim() === "" || v.includes("-----BEGIN CERTIFICATE-----"), "DATABASE_CA_CERT must be a PEM certificate (-----BEGIN CERTIFICATE----- ...), or empty")
    .optional(),
  REDIS_URL: z
    .url({ message: "REDIS_URL must be a URL like redis://host:6379" })
    .refine((v) => !isPlainUpstashUrl(v), "Upstash requires TLS: use rediss:// (two s's) in REDIS_URL"),
  PROVIDER_ORDER: z.string().default("groq,gemini,openrouter"),
  PROVIDER_TIMEOUT_MS: positiveInt(15_000),
  RATE_LIMIT_PER_MINUTE: positiveInt(60),
  RATE_LIMIT_PER_DAY: positiveInt(5_000),
  CACHE_TTL_SECONDS: positiveInt(3_600),
  // Empty or unset turns the admin API off. The message never includes the value.
  ADMIN_TOKEN: z
    .string()
    .trim()
    .refine((v) => v === "" || v.length >= 32, "ADMIN_TOKEN must be at least 32 characters, or empty to turn the admin API off")
    .optional(),
});

export interface Config {
  env: "development" | "test" | "production";
  port: number;
  trustProxy: boolean;
  databaseUrl: string;
  /** CA certificate (PEM) the database's TLS certificate must be signed by. undefined = use the URL as is. */
  databaseCaCert: string | undefined;
  redisUrl: string;
  providers: {
    /** Provider names in the order to try them, e.g. ["groq", "gemini", "openrouter"]. */
    order: string[];
    timeoutMs: number;
    /** API key per provider name. Missing or empty means "skip this provider". */
    apiKeys: Record<string, string | undefined>;
  };
  rateLimit: { perMinute: number; perDay: number };
  cache: { ttlSeconds: number };
  /** Bearer token for the /admin endpoints. undefined = admin API off. */
  adminToken: string | undefined;
}

/**
 * Each provider's key lives in <NAME>_API_KEY (GROQ_API_KEY, GEMINI_API_KEY, ...).
 * Reading it by name means adding a provider needs no change to this file.
 */
function providerApiKey(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[`${name.toUpperCase()}_API_KEY`]?.trim();
  return value ? value : undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    // prettifyError lists the variable names and what's wrong; it never prints values.
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  const e = parsed.data;

  const order = e.PROVIDER_ORDER.split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);

  return {
    env: e.NODE_ENV,
    port: e.PORT,
    trustProxy: e.TRUST_PROXY === "true",
    databaseUrl: e.DATABASE_URL,
    databaseCaCert: e.DATABASE_CA_CERT?.trim() || undefined,
    redisUrl: e.REDIS_URL,
    providers: {
      order,
      timeoutMs: e.PROVIDER_TIMEOUT_MS,
      apiKeys: Object.fromEntries(order.map((name) => [name, providerApiKey(env, name)])),
    },
    rateLimit: { perMinute: e.RATE_LIMIT_PER_MINUTE, perDay: e.RATE_LIMIT_PER_DAY },
    cache: { ttlSeconds: e.CACHE_TTL_SECONDS },
    adminToken: e.ADMIN_TOKEN || undefined,
  };
}
