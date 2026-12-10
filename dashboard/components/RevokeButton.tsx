"use client";

import { useState, useTransition } from "react";
import { revokeKeyAction } from "@/app/keys/actions";

/** Revoke asks once more before acting, since apps using the key stop working at once. */
export function RevokeButton({ id, name }: { id: string; name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // e.g. the session expired since the page loaded
  if (error) {
    return (
      <span role="alert" className="text-sm text-err">
        {error}
      </span>
    );
  }

  const button = "min-h-10 rounded-control px-3 py-1.5 text-sm transition-colors duration-150";

  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className={`${button} border border-line hover:bg-subtle`}>
        Revoke
      </button>
    );
  }
  return (
    <span className="flex gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await revokeKeyAction(id);
            if (result.error) setError(result.error);
          })
        }
        aria-label={`Confirm revoking ${name}`}
        className={`${button} bg-err font-medium text-white hover:bg-err/85 disabled:opacity-60`}
      >
        {pending ? "Revoking…" : "Revoke key"}
      </button>
      <button type="button" disabled={pending} onClick={() => setConfirming(false)} className={`${button} text-muted hover:bg-subtle hover:text-ink`}>
        Cancel
      </button>
    </span>
  );
}
