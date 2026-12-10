"use client";

/**
 * Light/dark switch. Until it is clicked the page follows the system setting.
 * A click picks the opposite of what is showing and remembers it. The label is
 * chosen by CSS (.when-light / .when-dark), so it is right on first paint.
 */
export function ThemeToggle() {
  function toggle() {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    root.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      // Storage blocked (private mode): the choice lasts until the page reloads.
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className="inline-flex h-10 items-center gap-1.5 rounded-control border border-line px-3 text-sm transition-colors duration-150 hover:bg-subtle"
    >
      <span className="when-light inline-flex items-center gap-1.5">
        <svg aria-hidden viewBox="0 0 16 16" className="size-3.5">
          <path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
        <span className="hidden sm:inline">Dark</span>
        <span className="sr-only sm:hidden">Switch to dark mode</span>
      </span>
      <span className="when-dark inline-flex items-center gap-1.5">
        <svg aria-hidden viewBox="0 0 16 16" className="size-3.5">
          <circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <span className="hidden sm:inline">Light</span>
        <span className="sr-only sm:hidden">Switch to light mode</span>
      </span>
    </button>
  );
}
