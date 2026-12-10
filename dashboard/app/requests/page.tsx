import { ProviderDot } from "@/components/ProviderDot";
import { formatDateTime, formatNumber } from "@/lib/format";
import { getRecentUsage, type UsageRow } from "@/lib/switchboard";

const LIMIT = 50;

export default async function RequestsPage() {
  const rows = await getRecentUsage(LIMIT);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Requests</h1>
        <p className="mt-1 text-sm text-muted">
          Latest {LIMIT} attempts, newest first · times in UTC. A request that fell back appears once per provider tried.
        </p>
      </div>

      <section className="panel overflow-hidden">
        {rows.length === 0 ? (
          <p className="px-5 py-8 text-sm text-muted sm:px-6">No requests yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-line text-xs text-muted">
                <tr>
                  <th scope="col" className="px-5 py-3 font-medium sm:px-6">Time</th>
                  <th scope="col" className="px-3 py-3 font-medium">Key</th>
                  <th scope="col" className="px-3 py-3 font-medium">Model</th>
                  <th scope="col" className="px-3 py-3 font-medium">Provider</th>
                  <th scope="col" className="px-3 py-3 font-medium">Status</th>
                  <th scope="col" className="px-3 py-3 text-right font-medium">ms</th>
                  <th scope="col" className="px-5 py-3 font-medium sm:px-6">Cache</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <Row key={row.id} row={row} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function Row({ row }: { row: UsageRow }) {
  const ok = row.status === "success";
  return (
    <tr className="transition-colors duration-150 hover:bg-subtle/60" title={`Request ${row.requestId}`}>
      <td className="px-5 py-3 whitespace-nowrap text-muted tabular-nums sm:px-6">{formatDateTime(row.createdAt)}</td>
      <td className="max-w-40 px-3 py-3">
        {row.key ? (
          <>
            <p className="truncate">{row.key.name}</p>
            <p className="font-mono text-xs text-muted">{row.key.prefix}…</p>
          </>
        ) : (
          <span className="text-muted">Deleted key</span>
        )}
      </td>
      <td className="max-w-56 px-3 py-3">
        <p className="truncate" title={row.model}>
          {row.model}
        </p>
        {row.requestedModel !== row.model && <p className="truncate text-xs text-muted">via {row.requestedModel}</p>}
      </td>
      <td className="px-3 py-3">
        <ProviderDot provider={row.provider} />
      </td>
      <td className="px-3 py-3 whitespace-nowrap" title={row.error ?? undefined}>
        <span className={`inline-flex items-center gap-1.5 tabular-nums ${ok ? "text-ok" : "text-err"}`}>
          <span aria-hidden>{ok ? "✓" : "✕"}</span>
          {ok ? "OK" : "Error"}
          {row.httpStatus !== null && <span className="text-muted">{row.httpStatus}</span>}
          {!ok && row.httpStatus === null && <span className="text-muted">no response</span>}
        </span>
      </td>
      <td className="px-3 py-3 text-right tabular-nums">{formatNumber(row.latencyMs)}</td>
      <td className="px-5 py-3 sm:px-6">
        {row.cacheHit ? <span className="font-medium text-ok">Hit</span> : <span className="text-muted">–</span>}
      </td>
    </tr>
  );
}
