"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { endSession, startSession } from "@/lib/auth";
import { clientIp, loginLimiter } from "@/lib/loginLimiter";
import { authSettings, passwordMatches } from "@/lib/session";

export type LoginState = { error: string | null };

const TOO_MANY = "Too many failed attempts. Try again later.";
const UNAVAILABLE = "Login is unavailable right now. Try again later.";

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const settings = authSettings(process.env);
  if (!settings) return { error: "Login isn't set up on this dashboard." };

  const ip = clientIp(await headers());
  const limiter = loginLimiter(process.env);

  // Checked before the password, so a blocked guesser can't test passwords at all.
  try {
    if (await limiter.isBlocked(ip)) return { error: TOO_MANY };
  } catch (err) {
    console.error("login refused: rate limiter unavailable", err instanceof Error ? err.message : err);
    return { error: UNAVAILABLE };
  }

  if (!passwordMatches(String(form.get("password") ?? ""), settings.password)) {
    try {
      await limiter.recordFailure(ip);
    } catch (err) {
      // The next attempt's isBlocked check fails too, and refuses it.
      console.error("could not count a failed login", err instanceof Error ? err.message : err);
    }
    return { error: "Wrong password." };
  }

  await startSession(settings);
  redirect("/keys");
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect("/");
}
