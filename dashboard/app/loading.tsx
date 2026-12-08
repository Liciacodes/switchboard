import { Skeleton } from "@/components/Skeleton";

// Placeholder for the Overview page while its data loads.
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div>
        <Skeleton className="h-7 w-36" />
        <Skeleton className="mt-2 h-4 w-28" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="panel p-4 sm:p-5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="mt-3 h-8 w-16" />
          </div>
        ))}
      </div>
      <div className="panel p-5 sm:p-6">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="mt-5 h-3 w-full" />
      </div>
      <div className="panel p-5 sm:p-6">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="mt-5 h-48 w-full" />
      </div>
    </div>
  );
}
