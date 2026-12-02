"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/c", label: "Home" },
  { href: "/c/jobs", label: "My jobs" },
  { href: "/c/account", label: "My account" },
];

/** The customer's three tabs. The current one is marked. */
export default function CustomerTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Customer" className="scroll-x flex min-w-0 gap-1">
      {TABS.map((t) => {
        const active = t.href === "/c" ? pathname === "/c" : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={`btn btn-sm shrink-0 ${active ? "btn-primary" : ""}`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
