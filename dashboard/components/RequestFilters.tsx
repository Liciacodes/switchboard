"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { CACHE_OPTIONS, requestsHref, STATUS_OPTIONS } from "@/lib/requests";
import type { RequestFilters as Filters } from "@/lib/switchboard";

type Option = { value: string; label: string };

/**
 * Provider / Status / Key / Cache selects and a request ID search. Every
 * change goes into the URL (replacing it, so Back leaves the page), and the
 * server renders the filtered list. Search waits for a short pause in typing.
 */
export function RequestFilters({ filters, providers, keys }: { filters: Filters; providers: Option[]; keys: Option[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(filters.q ?? "");
  const latest = useRef(filters);
  latest.current = filters;

  const apply = (change: Partial<Filters>) =>
    startTransition(() => router.replace(requestsHref({ ...latest.current, ...change }), { scroll: false }));

  // When the URL's search changes from outside (e.g. "Clear filters"), show it in the box.
  useEffect(() => setQ(filters.q ?? ""), [filters.q]);

  // Search after 350 ms without typing.
  useEffect(() => {
    if (q.trim() === (latest.current.q ?? "")) return;
    const timer = setTimeout(() => apply({ q: q.trim() || undefined }), 350);
    return () => clearTimeout(timer);
  }, [q]);

  return (
    <form
      role="search"
      aria-label="Filter requests"
      onSubmit={(e) => {
        e.preventDefault();
        apply({ q: q.trim() || undefined });
      }}
      className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap"
      data-pending={pending || undefined}
    >
      <Select label="Provider" value={filters.provider ?? ""} options={[{ value: "", label: "All" }, ...providers]} onChange={(provider) => apply({ provider })} />
      <Select label="Status" value={filters.status ?? ""} options={STATUS_OPTIONS} onChange={(status) => apply({ status })} />
      <Select label="Key" value={filters.key ?? ""} options={[{ value: "", label: "All" }, ...keys]} onChange={(key) => apply({ key })} />
      <Select label="Cache" value={filters.cache ?? ""} options={CACHE_OPTIONS} onChange={(cache) => apply({ cache })} />
      <label className="col-span-2 flex h-11 min-w-56 flex-1 items-center gap-2 rounded-control border border-line bg-panel px-4 transition-colors duration-150 focus-within:border-ink">
        <svg aria-hidden viewBox="0 0 16 16" className="size-4 shrink-0 text-muted">
          <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <span className="sr-only">Search by request ID</span>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          maxLength={128}
          placeholder="Search by request ID…"
          autoComplete="off"
          spellCheck={false}
          className="h-full min-w-0 flex-1 bg-transparent font-mono text-sm outline-none placeholder:font-sans placeholder:text-[15px] placeholder:text-muted"
        />
        {pending && <span className="text-xs text-muted">Updating…</span>}
      </label>
    </form>
  );
}

/** "Provider: All ▾": the visible text is drawn by us, the native select sits on top (invisible) for input and accessibility. */
function Select({ label, value, options, onChange }: { label: string; value: string; options: Option[]; onChange: (v: string | undefined) => void }) {
  const current = options.find((o) => o.value === value) ?? options[0]!;
  return (
    <label className="relative flex h-11 min-w-0 items-center gap-1 rounded-control border border-line bg-panel pr-9 pl-4 text-[15px] transition-colors duration-150 focus-within:border-ink has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink hover:bg-subtle">
      <span className="text-muted">{label}:</span>
      <span className="truncate font-semibold">{current.label}</span>
      <svg aria-hidden viewBox="0 0 16 16" className="absolute right-3.5 size-3.5 text-muted">
        <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value || undefined)}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
