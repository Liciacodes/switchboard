import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";

/**
 * Creates the Postgres client. Prisma 7 connects through a "driver adapter",
 * here the standard `pg` driver. Create one per process and reuse it: each
 * client holds a pool of database connections.
 */
export function createPrisma(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}

export type { PrismaClient };
