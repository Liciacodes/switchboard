import { Skeleton } from "@/components/Skeleton";

// Placeholder for the Overview page while its data loads (same layout as the page).
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Skeleton className="h-9 w-44" />
          <Skeleton className="mt-2.5 h-5 w-80 max-w-full" />
        </div>
        <Skeleton className="h-10 w-40" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="panel p-5 sm:p-6">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-3 h-10 w-24" />
            <Skeleton className="mt-3 h-4 w-40" />
            <Skeleton className="mt-6 h-10 w-full" />
          </div>
        ))}
      </div>
      <div className="panel p-5 sm:p-7">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="mt-5 h-12 w-full sm:h-14" />
        <Skeleton className="mt-5 h-4 w-2/3" />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="panel p-5 sm:p-7 lg:col-span-2">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-6 h-56 w-full sm:h-64" />
        </div>
        <div className="panel p-5 sm:p-7">
          <Skeleton className="h-5 w-24" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="mt-6 h-9 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}
