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
}

export interface UsageStore {
  record(entry: UsageEntry): Promise<void>;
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
}

/** In-memory version for tests: entries are kept in an array you can inspect. */
export class MemoryUsageStore implements UsageStore {
  readonly entries: UsageEntry[] = [];

  async record(entry: UsageEntry): Promise<void> {
    this.entries.push({ ...entry, latencyMs: Math.round(entry.latencyMs), error: truncateError(entry.error) });
  }
}
