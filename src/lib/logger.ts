/**
 * A tiny logger: every log is one line of JSON written with console.
 * JSON lines are easy to search locally and are understood by most hosting
 * platforms' log viewers, with no logging library needed.
 *
 * Example output:
 * {"time":"2026-12-08T10:00:00.000Z","level":"info","msg":"server started","port":3000}
 */

type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

// JSON.stringify turns an Error into {}, so copy out the useful parts.
function serialize(value: unknown): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  return value;
}

function shouldLog(level: Level): boolean {
  const env = process.env.NODE_ENV;
  if (env === "test") return level === "warn" || level === "error"; // keep test output readable
  if (level === "debug") return env === "development";
  return true;
}

function write(level: Level, msg: string, fields: Fields = {}): void {
  if (!shouldLog(level)) return;
  const entry: Fields = { time: new Date().toISOString(), level, msg };
  for (const [key, value] of Object.entries(fields)) entry[key] = serialize(value);
  const line = JSON.stringify(entry);
  if (level === "warn" || level === "error") console.error(line);
  else console.log(line);
}

export const logger = {
  debug: (msg: string, fields?: Fields) => write("debug", msg, fields),
  info: (msg: string, fields?: Fields) => write("info", msg, fields),
  warn: (msg: string, fields?: Fields) => write("warn", msg, fields),
  error: (msg: string, fields?: Fields) => write("error", msg, fields),
};
