import Link from "next/link";
import { CopyButton } from "./CopyButton";

/** Shown when a range has no requests: how to send the first one. */
export function EmptyState({ period, baseUrl }: { period: string; baseUrl: string }) {
  const command = `curl ${baseUrl}/v1/chat/completions \\
  -H "Authorization: Bearer sb_your_key" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"default","messages":[{"role":"user","content":"Hello!"}]}'`;

  return (
    <section className="panel p-6 sm:p-10">
      <div aria-hidden className="flex items-center gap-1.5">
        {["var(--cord-cache)", "var(--cord-groq)", "var(--cord-gemini)"].map((c) => (
          <span key={c} className="size-3 rounded-full border-2" style={{ borderColor: c }} />
        ))}
      </div>
      <h2 className="mt-5 text-xl font-semibold tracking-tight">No calls on the line yet</h2>
      <p className="mt-2 max-w-prose text-muted">
        Nothing went through Switchboard in {period}. Send a request and it will show up here: who answered, how fast, and
        whether the cache saved a trip.
      </p>
      <div className="mt-6 rounded-control border border-line bg-subtle">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
          <span className="text-xs font-medium text-muted">Terminal</span>
          <CopyButton text={command} label="Copy command" />
        </div>
        <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed">{command}</pre>
      </div>
      <p className="mt-4 text-sm text-muted">
        Replace <code className="font-mono text-ink">sb_your_key</code> with a key from the{" "}
        <Link href="/keys" className="font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
          Keys page
        </Link>
        .
      </p>
    </section>
  );
}
