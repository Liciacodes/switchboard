import Link from "next/link";
import { RequestDrawer } from "@/components/RequestDrawer";
import { RequestFilters } from "@/components/RequestFilters";
import { RequestsTable } from "@/components/RequestsTable";
import { providerStyle } from "@/lib/providers";
import { parseFilters, requestsHref } from "@/lib/requests";
import { getProviders, getRequests, listKeys } from "@/lib/switchboard";

const LIMIT = 50;

export default async function RequestsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const filters = parseFilters(params);
  const openId = typeof params.request === "string" ? params.request : null;

  const [requests, keys, providers] = await Promise.all([getRequests(filters, LIMIT), listKeys(), getProviders().catch(() => [])]);
  // A linked request may not be in the current list (older, or filtered out): look it up by id.
  const open = openId
    ? (requests.find((r) => r.requestId === openId) ??
      (await getRequests({ q: openId.slice(0, 128) }, 1)).find((r) => r.requestId === openId) ??
      null)
    : null;
  const filtered = Object.keys(filters).length > 0;

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Requests</h1>

      <RequestFilters
        filters={filters}
        providers={[{ value: "cache", label: "Cache" }, ...providers.map((p) => ({ value: p.name, label: providerStyle(p.name).label }))]}
        keys={keys.map((k) => ({ value: k.id, label: k.revokedAt ? `${k.name} (revoked)` : k.name }))}
      />

      <section className="panel overflow-hidden">
        {requests.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="font-medium">{filtered ? "No requests match these filters." : "No requests yet."}</p>
            <p className="mt-1 text-sm text-muted">
              {filtered ? (
                <Link href="/requests" className="font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
                  Clear filters
                </Link>
              ) : (
                "Requests appear here as soon as an app calls Switchboard."
              )}
            </p>
          </div>
        ) : (
          <RequestsTable requests={requests} selected={open?.requestId ?? null} href={(id) => requestsHref(filters, id)} />
        )}
      </section>

      {requests.length > 0 && (
        <p className="text-sm text-muted">
          {requests.length === LIMIT ? `The latest ${LIMIT} requests` : `${requests.length} ${requests.length === 1 ? "request" : "requests"}`}, newest
          first · times in UTC
          {filtered && (
            <>
              {" · "}
              <Link href="/requests" className="font-medium text-ink underline decoration-line underline-offset-4 hover:decoration-ink">
                Clear filters
              </Link>
            </>
          )}
        </p>
      )}

      <RequestDrawer request={open} closeHref={requestsHref(filters)} />
    </div>
  );
}
