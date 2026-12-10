import { PrismaPg } from "@prisma/adapter-pg";
import type { PoolConfig } from "pg";
import { PrismaClient } from "../generated/prisma/client.js";

/**
 * Creates the Postgres client. Prisma 7 connects through a "driver adapter",
 * here the standard `pg` driver. Create one per process and reuse it: each
 * client holds a pool of database connections.
 *
 * `caCert` (DATABASE_CA_CERT) is for hosted databases whose certificate is
 * signed by the provider's own CA, like Supabase. See postgresConnection.
 */
export function createPrisma(databaseUrl: string, caCert?: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg(postgresConnection(databaseUrl, caCert)) });
}

/** URL settings about TLS. With a CA certificate they are replaced by the `ssl` option below. */
const TLS_URL_PARAMS = ["sslmode", "sslrootcert", "sslcert", "sslkey", "sslaccept", "uselibpqcompat"];

/**
 * The `pg` connection settings.
 *
 * Without a CA certificate: just the URL, as before.
 *
 * With one: TLS is required and the server's certificate must be signed by
 * that CA and match the host name. The TLS settings in the URL are removed,
 * because `pg` lets any `sslmode` in the URL replace the `ssl` option (and it
 * treats `sslmode=require` as "verify against the system CAs", which fails
 * for a private CA). The same URL, `?sslmode=require` included, can then
 * still be used by the Prisma CLI for migrations.
 */
export function postgresConnection(databaseUrl: string, caCert?: string): PoolConfig {
  const ca = caCert ? normalizePem(caCert) : undefined;
  if (!ca) return { connectionString: databaseUrl };

  const url = new URL(databaseUrl);
  for (const name of TLS_URL_PARAMS) url.searchParams.delete(name);
  return { connectionString: url.toString(), ssl: { ca, rejectUnauthorized: true } };
}

/**
 * Hosting dashboards sometimes keep a pasted certificate's line breaks and
 * sometimes turn them into literal "\n". Accept both. Empty means "none".
 */
export function normalizePem(value: string): string | undefined {
  const pem = value.replace(/\\n/g, "\n").replace(/\r\n/g, "\n").trim();
  return pem ? `${pem}\n` : undefined;
}

export type { PrismaClient };
