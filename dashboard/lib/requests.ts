import type { RequestFilters } from "./switchboard";

/**
 * The Requests page keeps its filters (and the open request) in the URL.
 * These turn search params into safe filters and back into links.
 */

export const STATUS_OPTIONS = [
  { value: "", label: "All" },
  { value: "ok", label: "OK" },
  { value: "error", label: "Error" },
  { value: "fallback", label: "Fallback" },
];

export const CACHE_OPTIONS = [
  { value: "", label: "Any" },
  { value: "hit", label: "Hit" },
  { value: "miss", label: "Miss" },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() ?? "";

/** Only values Switchboard accepts; anything else is dropped (so a bad link shows everything, not an error). */
export function parseFilters(params: Params): RequestFilters {
  const provider = one(params.provider);
  const status = one(params.status);
  const key = one(params.key);
  const cache = one(params.cache);
  const q = one(params.q).slice(0, 128);
  return {
    ...(/^[a-z0-9_-]{1,40}$/.test(provider) && { provider }),
    ...(["ok", "error", "fallback"].includes(status) && { status }),
    ...(UUID.test(key) && { key }),
    ...(["hit", "miss"].includes(cache) && { cache }),
    ...(q && { q }),
  };
}

/** "/requests?status=fallback&request=…", leaving out empty values. */
export function requestsHref(filters: RequestFilters, request?: string): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) if (value) params.set(name, value);
  if (request) params.set("request", request);
  const query = params.toString();
  return query ? `/requests?${query}` : "/requests";
}
