"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "@/app/login/actions";

/** The admin password form. The check happens on the server, in loginAction. */
export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, { error: null });

  return (
    <form action={action} className="mt-5 grid gap-3">
      <label className="grid gap-1.5 text-sm">
        <span className="text-muted">Admin password</span>
        <input
          name="password"
          type="password"
          required
          autoComplete="current-password"
          // 16px on phones, so iOS doesn't zoom into the field.
          className="w-full rounded-control border border-line bg-panel px-3 py-2 text-base outline-none transition-colors duration-150 focus:border-ink sm:text-sm"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="min-h-10 rounded-control bg-ink px-4 py-2 text-sm font-medium text-panel transition-colors duration-150 hover:bg-ink/85 disabled:opacity-60"
      >
        {pending ? "Checking…" : "Log in"}
      </button>
      {state.error && (
        <p role="alert" className="text-sm text-err">
          {state.error}
        </p>
      )}
    </form>
  );
}
