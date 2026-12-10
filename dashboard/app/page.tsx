import { DailyChart } from "@/components/DailyChart";
import { RoutingStrip } from "@/components/RoutingStrip";
import { StatCard } from "@/components/StatCard";
import { getUsageSummary } from "@/lib/switchboard";

export default async function OverviewPage() {
  const summary = await getUsageSummary("7d");
  const { totals } = summary;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-muted">Last 7 days · UTC</p>
      </div>

      <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Requests today" value={summary.buckets.at(-1)?.requests ?? 0} />
        <StatCard label="Requests, 7 days" value={totals.requests} />
        <StatCard label="Cache hit rate" value={totals.requests ? totals.cacheHitRate * 100 : null} unit="%" />
        <StatCard label="Avg response time" value={totals.avgLatencyMs} unit="ms" />
      </section>

      <section className="panel p-5 sm:p-6">
        <h2 className="mb-4 text-sm font-medium">Where requests were answered</h2>
        <RoutingStrip summary={summary} />
      </section>

      <section className="panel p-5 sm:p-6">
        <h2 className="mb-5 text-sm font-medium">Requests per day</h2>
        <DailyChart days={summary.buckets.map((b) => ({ ...b, date: b.start.slice(0, 10) }))} />
      </section>
    </div>
  );
}
