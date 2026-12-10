import Link from "next/link";
import { formatDay, formatNumber, formatTime } from "@/lib/format";
import type { RequestRecord } from "@/lib/switchboard";
import { shownProvider } from "@/lib/trace";
import { ProviderDot } from "./ProviderDot";
import { StatusPill } from "./StatusPill";

/**
 * One row per request. The whole row is a link that opens the drawer
 * (?request=<id>); the link sits in the first cell and stretches over the row.
 * Below 1024px it becomes stacked rows instead of a wide table.
 */
export function RequestsTable({ requests, selected, href }: { requests: RequestRecord[]; selected: string | null; href: (id: string) => string }) {
  const today = new Date().toISOString().slice(0, 10);
  const when = (iso: string) => (iso.slice(0, 10) === today ? formatTime(iso) : `${formatDay(iso.slice(0, 10))} ${formatTime(iso)}`);

  return (
    <>
      <table className="hidden w-full text-left text-[15px] lg:table">
        <thead className="border-b border-line text-sm text-muted">
          <tr>
            <th scope="col" className="py-3.5 pr-3 pl-6 font-medium">Time</th>
            <th scope="col" className="px-3 py-3.5 font-medium">Key</th>
            <th scope="col" className="px-3 py-3.5 font-medium">Model</th>
            <th scope="col" className="px-3 py-3.5 font-medium">Provider</th>
            <th scope="col" className="px-3 py-3.5 font-medium">Status</th>
            <th scope="col" className="px-3 py-3.5 text-right font-medium">ms</th>
            <th scope="col" className="py-3.5 pr-6 pl-6 font-medium">Cache</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {requests.map((r) => (
            <tr
              key={r.requestId}
              data-selected={r.requestId === selected || undefined}
              className="relative transition-colors duration-150 hover:bg-subtle/70 data-selected:bg-subtle"
            >
              <td className="py-3.5 pr-3 pl-6 whitespace-nowrap tabular-nums">
                <Link
                  href={href(r.requestId)}
                  scroll={false}
                  aria-label={`Request ${r.requestId}, ${when(r.at)}: show details`}
                  className="outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ink/40 focus-visible:after:ring-inset"
                >
                  {when(r.at)}
                </Link>
              </td>
              <td className="max-w-44 truncate px-3 py-3.5">{r.key?.name ?? <span className="text-muted">Deleted key</span>}</td>
              <td className="max-w-52 truncate px-3 py-3.5">{r.requestedModel}</td>
              <td className="px-3 py-3.5">
                <ProviderDot provider={shownProvider(r)} />
              </td>
              <td className="px-3 py-3.5">
                <StatusPill request={r} />
              </td>
              <td className="px-3 py-3.5 text-right tabular-nums">{formatNumber(r.latencyMs)}</td>
              <td className={`py-3.5 pr-6 pl-6 ${r.cacheHit ? "font-medium" : "text-muted"}`}>{r.cacheHit ? "HIT" : "MISS"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="divide-y divide-line lg:hidden">
        {requests.map((r) => (
          <li key={r.requestId}>
            <Link
              href={href(r.requestId)}
              scroll={false}
              aria-current={r.requestId === selected || undefined}
              className="block px-4 py-3.5 transition-colors duration-150 active:bg-subtle aria-current:bg-subtle"
            >
              <span className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted tabular-nums">{when(r.at)}</span>
                <StatusPill request={r} />
              </span>
              <span className="mt-1.5 flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate font-medium">
                  {r.key?.name ?? "Deleted key"} <span className="font-normal text-muted">· {r.requestedModel}</span>
                </span>
              </span>
              <span className="mt-1 flex items-center justify-between gap-3 text-sm">
                <ProviderDot provider={shownProvider(r)} />
                <span className="text-muted tabular-nums">
                  {formatNumber(r.latencyMs)} ms · {r.cacheHit ? "HIT" : "MISS"}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
