"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { formatDateTime, formatNumber } from "@/lib/format";
import { CACHE, providerStyle } from "@/lib/providers";
import type { RequestRecord } from "@/lib/switchboard";
import { explain } from "@/lib/trace";
import { CopyButton } from "./CopyButton";
import { FallbackTrace } from "./FallbackTrace";
import { StatusPill } from "./StatusPill";

/**
 * Request details in a side drawer (a bottom sheet on phones). It is open
 * while the URL has ?request=<id>, so a request can be linked to. A native
 * <dialog> gives focus trapping, Esc to close and focus return for free;
 * closing (Esc, ✕, or a click outside) removes the id from the URL.
 */
export function RequestDrawer({ request, closeHref }: { request: RequestRecord | null; closeHref: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();

  useEffect(() => {
    const dialog = ref.current;
    if (request && dialog && !dialog.open) dialog.showModal();
  }, [request]);

  if (!request) return null;
  const r = request;
  const answer = r.attempts.find((a) => a.status === "success");
  const tokensIn = answer?.promptTokens;
  const tokensOut = answer?.completionTokens;

  return (
    <dialog
      // A new request opens a fresh dialog, so its trace plays again.
      key={r.requestId}
      ref={ref}
      aria-labelledby="request-details-title"
      className="drawer p-0"
      onClose={() => router.replace(closeHref, { scroll: false })}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className="flex h-full flex-col overflow-y-auto overscroll-contain">
        <div className="flex items-start justify-between gap-4 px-6 pt-6 sm:px-8 sm:pt-8">
          <div className="min-w-0">
            <h2 id="request-details-title" className="text-2xl font-bold tracking-tight">
              Request details
            </h2>
            <p className="mt-1 truncate font-mono text-[13px] text-muted" title={r.requestId}>
              req {r.requestId}
            </p>
          </div>
          <button
            type="button"
            onClick={() => ref.current?.close()}
            aria-label="Close"
            className="-mt-1 -mr-2 grid size-10 shrink-0 place-items-center rounded-control text-muted transition-colors duration-150 hover:bg-subtle hover:text-ink"
          >
            <svg aria-hidden viewBox="0 0 16 16" className="size-4">
              <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <dl className="mt-6 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 px-6 text-[15px] sm:px-8">
          <Row label="Status">
            <StatusPill request={r} />
          </Row>
          <Row label="Key">
            {r.key ? (
              <>
                {r.key.name} <span className="font-mono text-[13px] font-normal text-muted">· {r.key.prefix}…</span>
              </>
            ) : (
              <span className="text-muted">Deleted key</span>
            )}
          </Row>
          <Row label="Asked for">{r.requestedModel}</Row>
          <Row label="Answered by">
            {r.cacheHit ? (
              CACHE.label
            ) : answer?.provider ? (
              <>
                {providerStyle(answer.provider).label} <span className="font-normal text-muted">·</span> <span className="break-all">{answer.model}</span>
              </>
            ) : (
              <span className="text-err">Nobody</span>
            )}
          </Row>
          <Row label="Total time">{formatNumber(r.latencyMs)} ms</Row>
          <Row label="Cache">{r.cacheHit ? "HIT" : "MISS"}</Row>
          {tokensIn != null && tokensOut != null && (
            <Row label="Tokens">
              {formatNumber(tokensIn)} in · {formatNumber(tokensOut)} out
            </Row>
          )}
          <Row label="When">{formatDateTime(r.at)} UTC</Row>
        </dl>

        <section className="mt-8 px-6 sm:px-8">
          <h3 className="mb-5 text-lg font-semibold tracking-tight">{r.fallback ? "Fallback trace" : "Trace"}</h3>
          <FallbackTrace request={r} />
        </section>

        <p className="mx-6 mt-8 rounded-card bg-subtle p-5 text-[15px] leading-relaxed sm:mx-8">{explain(r)}</p>

        <div className="mt-auto flex items-center justify-between gap-3 px-6 py-6 sm:px-8">
          <span className="text-sm text-muted">Request ID</span>
          <CopyButton text={r.requestId} label="Copy ID" />
        </div>
      </div>
    </dialog>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 font-semibold">{children}</dd>
    </>
  );
}
