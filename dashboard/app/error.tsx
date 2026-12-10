"use client";

/*
 * Shown when a page cannot load its data from Switchboard. On the hosted demo
 * the usual reason is that the API was asleep (free hosting stops it after
 * 15 minutes without traffic) and takes up to a minute to start again.
 */
export default function ErrorPage() {
  return (
    <div className="panel p-6 sm:p-8">
      <h1 className="text-lg font-semibold">Switchboard is waking up</h1>
      <p className="mt-2 max-w-prose text-sm text-muted">
        The API couldn&apos;t be reached. On the hosted demo it sleeps when nobody has used it for a while, and starting
        again takes up to a minute. Try again shortly.
      </p>
      <p className="mt-2 max-w-prose text-sm text-muted">
        Running it yourself? Check that Switchboard is running, and that SWITCHBOARD_URL and ADMIN_TOKEN in
        dashboard/.env.local match it. The terminal running the dashboard shows the exact error.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="mt-5 min-h-10 rounded-control border border-line px-3 py-1.5 text-sm transition-colors duration-150 hover:bg-subtle"
      >
        Try again
      </button>
    </div>
  );
}
