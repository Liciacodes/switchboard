"use server";

import { revalidatePath } from "next/cache";
import { isLoggedIn } from "@/lib/auth";
import { createKey, revokeKey, SwitchboardError } from "@/lib/switchboard";

/*
 * Server Actions: these run on the dashboard's server, never in the browser,
 * so the admin token stays there. The page calls them through forms.
 *
 * Anyone can send a request to a server action, whatever the page shows, so
 * each one checks the login cookie itself before doing anything.
 */

const NOT_LOGGED_IN = "Log in to manage keys.";

export type CreateKeyState =
  | { status: "idle" }
  | { status: "created"; key: string; id: string; name: string }
  | { status: "error"; message: string };

export async function createKeyAction(_prev: CreateKeyState, form: FormData): Promise<CreateKeyState> {
  if (!(await isLoggedIn())) return { status: "error", message: NOT_LOGGED_IN };

  const name = String(form.get("name") ?? "").trim();
  if (!name) return { status: "error", message: "Give the key a name." };
  const rpmLimit = optionalLimit(form.get("rpm"));
  const rpdLimit = optionalLimit(form.get("rpd"));
  if (rpmLimit === "invalid" || rpdLimit === "invalid") {
    return { status: "error", message: "Limits must be whole numbers above 0, or empty for the defaults." };
  }

  try {
    const { key, record } = await createKey({ name, rpmLimit, rpdLimit });
    revalidatePath("/keys");
    return { status: "created", key, id: record.id, name: record.name };
  } catch (err) {
    // Switchboard's 400 messages say exactly what is wrong (e.g. "rpmLimit"); show those.
    if (err instanceof SwitchboardError && err.status === 400) return { status: "error", message: err.message };
    throw err;
  }
}

export async function revokeKeyAction(id: string): Promise<{ error: string | null }> {
  if (!(await isLoggedIn())) return { error: NOT_LOGGED_IN };

  await revokeKey(id);
  revalidatePath("/keys");
  return { error: null };
}

/** Empty = use Switchboard's defaults. (Checked here because NaN would reach Switchboard as null, i.e. "default".) */
function optionalLimit(value: FormDataEntryValue | null): number | undefined | "invalid" {
  const text = String(value ?? "").trim();
  if (text === "") return undefined;
  return /^[1-9]\d*$/.test(text) ? Number(text) : "invalid";
}
