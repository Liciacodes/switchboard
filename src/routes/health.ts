import express from "express";
import type { Redis } from "../db/redis.js";
import { logger } from "../lib/logger.js";

/**
 * GET /health: is Switchboard able to work? Checks Postgres and Redis.
 *
 *   200 {"status":"ok","checks":{"postgres":"ok","redis":"ok"}}
 *   503 {"status":"error","checks":{"postgres":"error","redis":"ok"}}
 *
 * No API key needed, so hosting platforms and docker compose can call it.
 * It never shows error details (those go to the logs), only ok/error.
 */

export interface HealthDeps {
  /** Throws if Postgres cannot answer, e.g. runs SELECT 1. */
  checkDatabase: () => Promise<unknown>;
  redis: Redis;
  /** Per-check time limit, so a hung dependency gives a quick 503. */
  timeoutMs?: number;
}

type CheckResult = "ok" | "error";

export function healthRoutes({ checkDatabase, redis, timeoutMs = 2_000 }: HealthDeps): express.Router {
  const routes = express.Router();

  routes.get("/health", async (_req, res) => {
    const [postgres, redisStatus] = await Promise.all([
      runCheck("postgres", checkDatabase, timeoutMs),
      runCheck("redis", () => redis.ping(), timeoutMs),
    ]);
    const healthy = postgres === "ok" && redisStatus === "ok";
    res.status(healthy ? 200 : 503).json({ status: healthy ? "ok" : "error", checks: { postgres, redis: redisStatus } });
  });

  return routes;
}

async function runCheck(name: string, check: () => Promise<unknown>, timeoutMs: number): Promise<CheckResult> {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      check(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${timeoutMs} ms`)), timeoutMs);
      }),
    ]);
    return "ok";
  } catch (err) {
    logger.error("health check failed", { check: name, err });
    return "error";
  } finally {
    clearTimeout(timer);
  }
}
