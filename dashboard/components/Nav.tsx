"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/", label: "Overview" },
  { href: "/keys", label: "Keys" },
  { href: "/requests", label: "Requests" },
];

export function Nav({ className = "" }: { className?: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className={`flex gap-1 ${className}`}>
      {links.map(({ href, label }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-10 items-center rounded-control px-3.5 text-[15px] transition-colors duration-150 ${
              active ? "bg-subtle font-medium text-ink" : "text-muted hover:bg-subtle hover:text-ink"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
