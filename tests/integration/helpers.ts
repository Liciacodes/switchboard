import { createPrisma, type PrismaClient } from "../../src/db/prisma.js";

/**
 * Shared setup for integration tests. They need a real Postgres with the
 * migrations applied (`npm run db:migrate`), at DATABASE_URL.
 */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set to run integration tests`);
  return value;
}

let prisma: PrismaClient | undefined;

export function testPrisma(): PrismaClient {
  prisma ??= createPrisma(requireEnv("DATABASE_URL"));
  return prisma;
}

/** Empties the tables so every test starts clean. Usage rows go first (they point at keys). */
export async function resetDatabase(): Promise<void> {
  const db = testPrisma();
  await db.usageLog.deleteMany();
  await db.apiKey.deleteMany();
}
