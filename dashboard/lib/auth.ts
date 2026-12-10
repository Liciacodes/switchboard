import "server-only";
import { cookies } from "next/headers";
import { authSettings, createSession, isValidSession, SESSION_COOKIE, type AuthSettings } from "./session";

/*
 * The login, wired to Next.js cookies. Pages use isLoggedIn() to decide what
 * to show; every server action that changes something checks it again
 * itself, because a server action can be called without the page.
 */

/** True when login is set up (DASHBOARD_PASSWORD and DASHBOARD_SESSION_SECRET). */
export function loginEnabled(): boolean {
  return authSettings(process.env) !== null;
}

export async function isLoggedIn(): Promise<boolean> {
  const settings = authSettings(process.env);
  if (!settings) return false;
  return isValidSession((await cookies()).get(SESSION_COOKIE)?.value, settings);
}

// Not readable from JavaScript, sent only over HTTPS (browsers also allow it on
// http://localhost), and not sent along when another site posts to this one.
const COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

export async function startSession(settings: AuthSettings): Promise<void> {
  const { value, expires } = createSession(settings);
  (await cookies()).set(SESSION_COOKIE, value, { ...COOKIE_OPTIONS, expires });
}

/** Overwrites the cookie with an empty one that expires at once. */
export async function endSession(): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, "", { ...COOKIE_OPTIONS, maxAge: 0 });
}

/** Shows the "Demo data" badge (DASHBOARD_DEMO=true). */
export function isDemo(): boolean {
  return process.env.DASHBOARD_DEMO?.trim().toLowerCase() === "true";
}
