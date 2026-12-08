import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createPrisma } from "../src/db/prisma.js";
import { generateApiKey } from "../src/lib/apiKeys.js";
import { PrismaKeyStore, type ApiKeyRecord, type KeyStore } from "../src/stores/keyStore.js";

/**
 * Manage Switchboard API keys from the command line.
 *
 *   npm run keys -- create --name "blog-backend"
 *   npm run keys -- create --name "batch-job" --rpm 10 --rpd 1000
 *   npm run keys -- list
 *   npm run keys -- revoke sb_AbC123xYz      (by prefix or id)
 *
 * In Docker:  docker compose exec api node dist/scripts/keys.js list
 */

const USAGE = `Usage:
  keys create --name <name> [--rpm N] [--rpd N]
                               Create a key and print it once. --rpm / --rpd set its
                               own per-minute / per-day limits (default: from .env)
  keys list                    Show all keys (never the full key)
  keys revoke <id|prefix>      Revoke a key; apps using it get 401 from then on`;

type Print = (line: string) => void;

/** Runs one command and returns the process exit code. Separate from main() so tests can call it. */
export async function runKeys(argv: string[], store: KeyStore, print: Print = console.log): Promise<number> {
  const [command, ...rest] = argv;

  switch (command) {
    case "create": {
      let values: { name?: string; rpm?: string; rpd?: string };
      try {
        ({ values } = parseArgs({
          args: rest,
          options: { name: { type: "string" }, rpm: { type: "string" }, rpd: { type: "string" } },
          strict: true,
        }));
      } catch (err) {
        // Unknown flags, or a value that looks like a flag (e.g. "--rpm -5").
        print(`Error: ${err instanceof Error ? err.message : String(err)}`);
        print("--rpm and --rpd must be whole numbers greater than 0");
        print(USAGE);
        return 1;
      }
      const name = values.name?.trim();
      if (!name) {
        print("Error: --name is required, e.g. keys create --name blog-backend");
        return 1;
      }
      const rpmLimit = parseLimit(values.rpm);
      const rpdLimit = parseLimit(values.rpd);
      if (rpmLimit === "invalid" || rpdLimit === "invalid") {
        print("Error: --rpm and --rpd must be whole numbers greater than 0");
        return 1;
      }
      const { key, hash, prefix } = generateApiKey();
      const record = await store.create({ name, prefix, hash, rpmLimit, rpdLimit });
      print(`Created key "${record.name}" (id ${record.id})`);
      print(`Limits: ${formatLimits(record)}`);
      print("");
      print(`  ${key}`);
      print("");
      print("Copy it now: this is the only time it will be shown. Only its hash is stored.");
      return 0;
    }

    case "list": {
      const keys = await store.list();
      if (keys.length === 0) {
        print("No keys yet. Create one with: keys create --name <name>");
        return 0;
      }
      for (const key of keys) print(formatKey(key));
      return 0;
    }

    case "revoke": {
      const target = rest[0]?.trim();
      if (!target) {
        print("Error: give the key's id or prefix, e.g. keys revoke sb_AbC123xYz");
        return 1;
      }
      const key = await store.revoke(target);
      if (!key) {
        print(`Error: no key with id or prefix "${target}"`);
        return 1;
      }
      print(`Revoked key "${key.name}" (${key.prefix}) at ${key.revokedAt?.toISOString()}`);
      return 0;
    }

    default:
      print(USAGE);
      return command === undefined || command === "help" || command === "--help" ? 0 : 1;
  }
}

/** undefined = flag not given (use the defaults), a number = the limit, "invalid" = bad input. */
function parseLimit(value: string | undefined): number | undefined | "invalid" {
  if (value === undefined) return undefined;
  return /^[1-9]\d*$/.test(value.trim()) ? Number(value.trim()) : "invalid";
}

function formatLimits(key: ApiKeyRecord): string {
  const rpm = key.rpmLimit ?? "default";
  const rpd = key.rpdLimit ?? "default";
  return `${rpm}/min, ${rpd}/day`;
}

function formatKey(key: ApiKeyRecord): string {
  const status = key.revokedAt ? `revoked ${key.revokedAt.toISOString()}` : "active";
  const lastUsed = key.lastUsedAt ? key.lastUsedAt.toISOString() : "never";
  return `${key.prefix}…  ${key.name}  [${status}]  limits=${formatLimits(key)}  id=${key.id}  created=${key.createdAt.toISOString()}  last used=${lastUsed}`;
}

async function main(): Promise<void> {
  const databaseUrl = process.env["DATABASE_URL"];
  if (!databaseUrl) {
    console.error("DATABASE_URL is not set. Put it in .env or the environment.");
    process.exit(1);
  }
  const prisma = createPrisma(databaseUrl);
  try {
    process.exitCode = await runKeys(process.argv.slice(2), new PrismaKeyStore(prisma));
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

// Run only when executed directly (not when a test imports this file).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
