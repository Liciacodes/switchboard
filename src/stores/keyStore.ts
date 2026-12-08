import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../db/prisma.js";

/**
 * Everything the app needs to do with API keys, behind one interface.
 * The app only ever talks to `KeyStore`, so tests can use the in-memory
 * version and production uses the Postgres one.
 */

/** A key as the app sees it. The hash is deliberately left out: nothing outside the store needs it. */
export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  rpmLimit: number | null;
  rpdLimit: number | null;
  revokedAt: Date | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface NewApiKey {
  name: string;
  prefix: string;
  hash: string;
  rpmLimit?: number | null;
  rpdLimit?: number | null;
}

export interface KeyStore {
  create(input: NewApiKey): Promise<ApiKeyRecord>;
  /** Finds a key by its SHA-256 hash, revoked or not. The caller decides what revoked means. */
  findByHash(hash: string): Promise<ApiKeyRecord | null>;
  /** All keys, newest first. */
  list(): Promise<ApiKeyRecord[]>;
  /** Revokes by id or by prefix. Returns the key, or null if none matched. Revoking twice is harmless. */
  revoke(idOrPrefix: string): Promise<ApiKeyRecord | null>;
  /** Records that the key was just used. */
  touch(id: string): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Columns to read: everything except the hash.
const publicFields = {
  id: true,
  name: true,
  prefix: true,
  rpmLimit: true,
  rpdLimit: true,
  revokedAt: true,
  lastUsedAt: true,
  createdAt: true,
} as const;

export class PrismaKeyStore implements KeyStore {
  constructor(private readonly prisma: PrismaClient) {}

  create(input: NewApiKey): Promise<ApiKeyRecord> {
    return this.prisma.apiKey.create({
      data: {
        name: input.name,
        prefix: input.prefix,
        hash: input.hash,
        rpmLimit: input.rpmLimit ?? null,
        rpdLimit: input.rpdLimit ?? null,
      },
      select: publicFields,
    });
  }

  findByHash(hash: string): Promise<ApiKeyRecord | null> {
    return this.prisma.apiKey.findUnique({ where: { hash }, select: publicFields });
  }

  list(): Promise<ApiKeyRecord[]> {
    return this.prisma.apiKey.findMany({ orderBy: { createdAt: "desc" }, select: publicFields });
  }

  async revoke(idOrPrefix: string): Promise<ApiKeyRecord | null> {
    // The id column is a UUID, so only search it when the input looks like one.
    const where = UUID.test(idOrPrefix) ? { id: idOrPrefix } : { prefix: idOrPrefix };
    const key = await this.prisma.apiKey.findUnique({ where, select: publicFields });
    if (!key) return null;
    if (key.revokedAt) return key; // already revoked: keep the original date
    return this.prisma.apiKey.update({ where: { id: key.id }, data: { revokedAt: new Date() }, select: publicFields });
  }

  async touch(id: string): Promise<void> {
    await this.prisma.apiKey.update({ where: { id }, data: { lastUsedAt: new Date() }, select: { id: true } });
  }
}

/** In-memory version for tests. Same behaviour, nothing persisted. */
export class MemoryKeyStore implements KeyStore {
  private readonly rows = new Map<string, ApiKeyRecord & { hash: string }>();

  async create(input: NewApiKey): Promise<ApiKeyRecord> {
    for (const row of this.rows.values()) {
      if (row.prefix === input.prefix || row.hash === input.hash) throw new Error("Unique constraint failed");
    }
    const row = {
      id: randomUUID(),
      name: input.name,
      prefix: input.prefix,
      hash: input.hash,
      rpmLimit: input.rpmLimit ?? null,
      rpdLimit: input.rpdLimit ?? null,
      revokedAt: null,
      lastUsedAt: null,
      createdAt: new Date(),
    };
    this.rows.set(row.id, row);
    return strip(row);
  }

  async findByHash(hash: string): Promise<ApiKeyRecord | null> {
    for (const row of this.rows.values()) if (row.hash === hash) return strip(row);
    return null;
  }

  async list(): Promise<ApiKeyRecord[]> {
    // Reverse of insertion order = newest first, even when two keys share a timestamp.
    return [...this.rows.values()].reverse().map(strip);
  }

  async revoke(idOrPrefix: string): Promise<ApiKeyRecord | null> {
    const row = [...this.rows.values()].find((r) => r.id === idOrPrefix || r.prefix === idOrPrefix);
    if (!row) return null;
    row.revokedAt ??= new Date();
    return strip(row);
  }

  async touch(id: string): Promise<void> {
    const row = this.rows.get(id);
    if (row) row.lastUsedAt = new Date();
  }
}

function strip({ hash: _hash, ...rest }: ApiKeyRecord & { hash: string }): ApiKeyRecord {
  return { ...rest };
}
