"use client";

import { useActionState } from "react";
import { createKeyAction, type CreateKeyState } from "@/app/keys/actions";
import { CopyButton } from "./CopyButton";

const input =
  "w-full rounded-control border border-line bg-panel px-3 py-2 text-sm tabular-nums outline-none transition-colors duration-150 placeholder:text-muted/70 focus:border-ink";

/** Create-key form. A new key appears once, in a box that slides open, with a copy button. */
export function CreateKeyForm() {
  const [state, action, pending] = useActionState<CreateKeyState, FormData>(createKeyAction, { status: "idle" });

  return (
    <section className="panel p-5 sm:p-6">
      <h2 className="text-sm font-medium">Create a key</h2>
      <form action={action} className="mt-4 grid gap-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end">
        <label className="grid gap-1.5 text-sm">
          <span className="text-muted">Name</span>
          <input name="name" required maxLength={100} placeholder="blog-backend" autoComplete="off" className={input} />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="text-muted">Per minute</span>
          <input name="rpm" type="number" min={1} step={1} inputMode="numeric" placeholder="Default" className={input} />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="text-muted">Per day</span>
          <input name="rpd" type="number" min={1} step={1} inputMode="numeric" placeholder="Default" className={input} />
        </label>
        <button
          type="submit"
          disabled={pending}
          className="rounded-control bg-ink px-4 py-2 text-sm font-medium text-panel transition-colors duration-150 hover:bg-ink/85 disabled:opacity-60"
        >
          {pending ? "Creating…" : "Create key"}
        </button>
      </form>

      {state.status === "error" && (
        <p role="alert" className="mt-3 text-sm text-err">
          {state.message}
        </p>
      )}

      {state.status === "created" && (
        // keyed by id, so each new key slides open again
        <div key={state.id} className="slide-open">
          <div className="min-h-0 overflow-hidden">
            <div role="status" className="mt-4 rounded-control border border-ok/30 bg-ok/5 p-4">
              <p className="text-sm">
                <span className="font-medium">{state.name}</span> created. Copy the key now: it won&apos;t be shown again.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="min-w-0 flex-1 rounded-control border border-line bg-panel px-3 py-2 font-mono text-sm break-all select-all">
                  {state.key}
                </code>
                <CopyButton text={state.key} />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
