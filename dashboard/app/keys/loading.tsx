import { Skeleton } from "@/components/Skeleton";

// Placeholder for the Keys page while its data loads.
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div>
        <Skeleton className="h-7 w-24" />
        <Skeleton className="mt-2 h-4 w-24" />
      </div>
      <div className="panel p-5 sm:p-6">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="mt-4 h-10 w-full" />
      </div>
      <div className="panel divide-y divide-line">
        {[0, 1, 2].map((i) => (
          <div key={i} className="px-5 py-4 sm:px-6">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="mt-2 h-3 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}
