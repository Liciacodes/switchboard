/*
 * Slows down password guessing. Only FAILED logins are counted:
 *   - 5 per IP address in 15 minutes
 *   - 30 from everyone together in 1 hour (stops guessing spread over many IPs)
 * Once a limit is reached, every login is refused until its window ends, even
 * with the right password, so a blocked guesser learns nothing.
 *
 * On Vercel each request may run in a different short-lived instance, so the
 * counts live in Upstash Redis (its REST API, called with plain fetch). With
 * no Upstash settings (local development, tests) they live in this process.
 *
 * If Upstash can't be reached, the limiter throws and login is refused: for
 * a password, being locked out for a while is safer than unlimited guesses.
 */

export const LOGIN_LIMITS = {
  perIp: 5,
  ipWindowSeconds: 15 * 60,
  global: 30,
  globalWindowSeconds: 60 * 60,
} as const;

export interface LoginLimiter {
  /** True if logins from this IP are refused right now. Throws if the counts can't be read. */
  isBlocked(ip: string): Promise<boolean>;
  /** Counts one failed login from this IP. Throws if the counts can't be written. */
  recordFailure(ip: string): Promise<void>;
}

const ipKey = (ip: string) => `sb:login-fail:ip:${ip.slice(0, 64)}`;
const GLOBAL_KEY = "sb:login-fail:all";

/** Counts in this process. Each window starts at the first failure. */
export function memoryLoginLimiter(now: () => number = Date.now): LoginLimiter {
  const counts = new Map<string, { count: number; resetAt: number }>();
  const current = (key: string) => {
    const entry = counts.get(key);
    return entry && entry.resetAt > now() ? entry.count : 0;
  };
  const bump = (key: string, windowSeconds: number) => {
    const entry = counts.get(key);
    if (entry && entry.resetAt > now()) entry.count++;
    else counts.set(key, { count: 1, resetAt: now() + windowSeconds * 1000 });
  };
  return {
    async isBlocked(ip) {
      return current(ipKey(ip)) >= LOGIN_LIMITS.perIp || current(GLOBAL_KEY) >= LOGIN_LIMITS.global;
    },
    async recordFailure(ip) {
      bump(ipKey(ip), LOGIN_LIMITS.ipWindowSeconds);
      bump(GLOBAL_KEY, LOGIN_LIMITS.globalWindowSeconds);
    },
  };
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** Counts in Upstash Redis, through its REST pipeline endpoint (one HTTP call per check). */
export function upstashLoginLimiter(url: string, token: string, fetchFn: Fetch = (input, init) => fetch(input, init)): LoginLimiter {
  async function pipeline(commands: (string | number)[][]): Promise<unknown[]> {
    const res = await fetchFn(`${url.replace(/\/+$/, "")}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) throw new Error(`Upstash answered ${res.status}`);
    const body = (await res.json()) as { result?: unknown; error?: string }[];
    if (!Array.isArray(body) || body.length !== commands.length) throw new Error("Unexpected answer from Upstash");
    return body.map((item) => {
      if (item.error) throw new Error(`Upstash error: ${item.error}`);
      return item.result;
    });
  }

  return {
    async isBlocked(ip) {
      const [forIp, forAll] = await pipeline([
        ["GET", ipKey(ip)],
        ["GET", GLOBAL_KEY],
      ]);
      return Number(forIp ?? 0) >= LOGIN_LIMITS.perIp || Number(forAll ?? 0) >= LOGIN_LIMITS.global;
    },
    async recordFailure(ip) {
      // EXPIRE ... NX sets the window only on the first failure, so it isn't pushed back by later ones.
      await pipeline([
        ["INCR", ipKey(ip)],
        ["EXPIRE", ipKey(ip), LOGIN_LIMITS.ipWindowSeconds, "NX"],
        ["INCR", GLOBAL_KEY],
        ["EXPIRE", GLOBAL_KEY, LOGIN_LIMITS.globalWindowSeconds, "NX"],
      ]);
    },
  };
}

let inProcess: LoginLimiter | undefined;

/** Upstash when both settings are present, otherwise the in-process counts. */
export function loginLimiter(env: Record<string, string | undefined>): LoginLimiter {
  const url = env.UPSTASH_REDIS_REST_URL?.trim();
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (url && token) return upstashLoginLimiter(url, token);
  return (inProcess ??= memoryLoginLimiter());
}

/**
 * The visitor's IP. Vercel sets x-real-ip and x-forwarded-for itself (it
 * replaces whatever the browser sent). Locally neither is set.
 */
export function clientIp(headers: { get(name: string): string | null }): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}
