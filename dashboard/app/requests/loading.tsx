import { Skeleton } from "@/components/Skeleton";

// Placeholder for the Requests page while its data loads.
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div>
        <Skeleton className="h-7 w-32" />
        <Skeleton className="mt-2 h-4 w-80 max-w-full" />
      </div>
      <div className="panel divide-y divide-line">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex gap-6 px-5 py-4 sm:px-6">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
}
