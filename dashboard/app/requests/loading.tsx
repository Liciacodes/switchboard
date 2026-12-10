import { Skeleton } from "@/components/Skeleton";

// Placeholder for the Requests page while its data loads (same layout as the page).
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-9 w-40" />
      <div className="grid grid-cols-2 gap-3 sm:flex">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-11 sm:w-36" />
        ))}
        <Skeleton className="col-span-2 h-11 sm:flex-1" />
      </div>
      <div className="panel divide-y divide-line">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex items-center gap-6 px-6 py-4">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-6 w-16 rounded-full" />
            <Skeleton className="hidden h-4 w-12 sm:block" />
          </div>
        ))}
      </div>
    </div>
  );
}
