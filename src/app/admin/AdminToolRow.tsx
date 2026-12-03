"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ADMIN_TOOLS } from "@/ui/nav";

/**
 * The admin tools as one scrollable row of page filters, shown inside the
 * page content. It is not a second navigation bar: the phone keeps one top
 * bar and one tab bar.
 */
export default function AdminToolRow() {
  const pathname = usePathname();
  return (
    <nav aria-label="Accounts and permissions" data-hscroll className="ui-pill-row">
      {ADMIN_TOOLS.map((t) => {
        const on = pathname === t.href || pathname.startsWith(t.href + "/");
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={`pill whitespace-nowrap ${on ? "pill-active" : ""}`.trim()}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
