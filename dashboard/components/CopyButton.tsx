"use client";

import { useEffect, useState } from "react";

/** Copies text to the clipboard; the label swaps to a "Copied" check for 2 seconds. */
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2_000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex min-h-10 min-w-24 shrink-0 items-center justify-center gap-1.5 rounded-control border border-line bg-panel px-3 py-1.5 text-sm font-medium transition-colors duration-150 hover:bg-subtle"
    >
      {state === "copied" ? (
        <>
          <svg aria-hidden viewBox="0 0 16 16" className="size-4 text-ok">
            <path d="M3 8.5l3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Copied
        </>
      ) : state === "failed" ? (
        "Select & copy"
      ) : (
        label
      )}
      <span className="sr-only" aria-live="polite">
        {state === "copied" ? "Copied to clipboard" : ""}
      </span>
    </button>
  );
}
