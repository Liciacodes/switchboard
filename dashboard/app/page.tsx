import { EmptyState } from "@/components/EmptyState";
import { RangeSwitcher } from "@/components/RangeSwitcher";
import { RoutingStrip } from "@/components/RoutingStrip";
import { StackedChart } from "@/components/StackedChart";
import { StatCard } from "@/components/StatCard";
import { TopKeys } from "@/components/TopKeys";
import { formatMs, formatNumber, splitMs } from "@/lib/format";
import { parseRange, rangeInfo, trend } from "@/lib/overview";
import { providerStyle } from "@/lib/providers";
import { getUsageSummary, switchboardUrl, type UsageSummary } from "@/lib/switchboard";

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ range?: string | string[] }> }) {
  const range = parseRange((await searchParams).range);
  const info = rangeInfo(range);
  const summary = await getUsageSummary(range);
  const empty = summary.totals.requests === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Overview</h1>
          <p className="mt-1.5 text-muted sm:text-[17px]">Every request through your gateway · times in UTC</p>
        </div>
        <RangeSwitcher current={range} />
      </div>

      {empty ? <EmptyState period={info.period} baseUrl={switchboardUrl()} /> : <Dashboard summary={summary} info={info} />}
    </div>
  );
}

function Dashboard({ summary, info }: { summary: UsageSummary; info: ReturnType<typeof rangeInfo> }) {
  const { totals, previous, buckets } = summary;
  const requestsTrend = trend(totals.requests, previous.requests);
  const latency = totals.avgLatencyMs === null ? null : splitMs(totals.avgLatencyMs);

  return (
    <>
      <section aria-label="Key numbers" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Requests"
          value={totals.requests}
          context={<TrendLine trend={requestsTrend} previous={info.previous} />}
          spark={buckets.map((b) => b.requests)}
          sparkColor="var(--ink)"
        />
        <StatCard
          label="Cache hit rate"
          value={totals.cacheHitRate * 100}
          unit="%"
          context={`${formatNumber(totals.cacheHits)} answered from cache`}
          spark={buckets.map((b) => (b.requests ? b.cacheHits / b.requests : null))}
          sparkColor="var(--cord-cache)"
        />
        <StatCard
          label="Avg response time"
          value={latency === null ? null : latency.unit === "ms" ? (totals.avgLatencyMs ?? 0) : latency.value}
          unit={latency?.unit}
          context={
            totals.minLatencyMs !== null && totals.maxLatencyMs !== null
              ? `fastest ${formatMs(totals.minLatencyMs)} · slowest ${formatMs(totals.maxLatencyMs)}`
              : "no answers yet"
          }
          spark={buckets.map((b) => b.avgLatencyMs)}
          sparkColor="var(--muted)"
        />
        <StatCard
          label="Fallbacks"
          value={totals.fallbacks}
          context={fallbackLine(summary)}
          spark={buckets.map((b) => b.fallbacks)}
          sparkColor="var(--muted)"
        />
      </section>

      <section className="panel p-5 sm:p-7">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold tracking-tight">Who answered</h2>
          <p className="text-sm text-muted tabular-nums">
            {formatNumber(totals.requests)} {totals.requests === 1 ? "request" : "requests"} in {info.period}
          </p>
        </div>
        <RoutingStrip summary={summary} />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="panel p-5 sm:p-7 lg:col-span-2">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-lg font-semibold tracking-tight">Requests per {summary.bucket}</h2>
            <p className="text-sm text-muted">stacked by who answered</p>
          </div>
          <StackedChart summary={summary} />
        </section>

        <section className="panel p-5 sm:p-7">
          <div className="mb-6 flex items-baseline justify-between gap-4">
            <h2 className="text-lg font-semibold tracking-tight">Top keys</h2>
            <p className="text-sm text-muted">{info.label}</p>
          </div>
          <TopKeys keys={summary.topKeys} />
        </section>
      </div>
    </>
  );
}

function TrendLine({ trend: t, previous }: { trend: ReturnType<typeof trend>; previous: string }) {
  switch (t.kind) {
    case "up":
    case "down":
      return (
        <>
          <span className={`font-medium ${t.kind === "up" ? "text-ok-text" : "text-ink"}`}>
            <span aria-hidden>{t.kind === "up" ? "↑" : "↓"}</span> {t.percent}%
            <span className="sr-only">{t.kind === "up" ? " more" : " fewer"}</span>
          </span>{" "}
          vs {previous}
        </>
      );
    case "same":
      return <>same as {previous}</>;
    case "new":
      return <>none in the {previous}</>;
    case "none":
      return null;
  }
}

/** "Groq → Gemini · all answered", or how many got no answer. */
function fallbackLine({ totals, fallbackRoutes }: UsageSummary): string {
  if (totals.fallbacks === 0) return "every request answered first time";
  const top = fallbackRoutes.find((r) => r.to !== null) ?? fallbackRoutes[0]!;
  const path = `${providerStyle(top.from).label} → ${top.to ? providerStyle(top.to).label : "no answer"}`;
  const lost = totals.fallbacks - totals.fallbacksAnswered;
  return `${path} · ${lost === 0 ? "all answered" : `${formatNumber(lost)} unanswered`}`;
}
