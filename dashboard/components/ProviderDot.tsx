import { CACHE, providerStyle } from "@/lib/providers";

/** Provider name with its colour dot. A cache hit has no provider, so it shows "Cache". */
export function ProviderDot({ provider }: { provider: string | null }) {
  const { label, color } = provider === null ? CACHE : providerStyle(provider);
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}
