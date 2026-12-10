"use client";

// Shown when a page cannot load its data from Switchboard.
export default function ErrorPage() {
  return (
    <div className="panel p-6 sm:p-8">
      <h1 className="text-lg font-semibold">Can&apos;t reach Switchboard</h1>
      <p className="mt-2 max-w-prose text-sm text-muted">
        Check that Switchboard is running, and that SWITCHBOARD_URL and ADMIN_TOKEN in dashboard/.env.local match it.
        The terminal running the dashboard shows the exact error.
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="mt-5 rounded-control border border-line px-3 py-1.5 text-sm transition-colors duration-150 hover:bg-subtle"
      >
        Try again
      </button>
    </div>
  );
}
