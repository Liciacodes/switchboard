import { providerStyle } from "@/lib/providers";
import { getProviders } from "@/lib/switchboard";

/**
 * Which providers have an API key on the Switchboard server. Configured ones
 * show their cord colour; the rest are greyed out. On phones only the dots
 * show. If Switchboard can't be reached this shows nothing: the page itself
 * explains the problem.
 */
export async function ProvidersStatus() {
  const providers = await getProviders().catch(() => null);
  if (!providers) return null;

  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="hidden text-muted lg:inline">Providers</span>
      <ul aria-label="Providers" className="flex items-center gap-2.5 lg:gap-3.5">
        {providers.map(({ name, configured }) => {
          const { label, color } = providerStyle(name);
          return (
            <li
              key={name}
              title={`${label}: ${configured ? "configured" : "not configured (no API key)"}`}
              className={`flex items-center gap-1.5 ${configured ? "text-ink" : "text-muted/60"}`}
            >
              <span
                aria-hidden
                className="size-2 rounded-full"
                style={{ backgroundColor: configured ? color : "color-mix(in srgb, var(--muted) 40%, transparent)" }}
              />
              <span className="hidden lg:inline">{label}</span>
              <span className="sr-only lg:hidden">{label}</span>
              <span className="sr-only">{configured ? "configured" : "not configured"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
