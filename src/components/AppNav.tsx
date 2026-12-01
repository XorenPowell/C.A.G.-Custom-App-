"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Persistent navigation, lifted from the design mockup.
 *
 * Previously every screen only had a back link, so moving between Jobs and
 * Partnerships meant returning to Home first. On a 117-partnership book that
 * round trip happens constantly. Scrolls sideways rather than wrapping, so it
 * stays one line on a phone.
 */
// `module` is the permission key (app_modules, migration 050). Null means
// every signed-in staff member sees it.
const ITEMS: { href: string; label: string; module: string | null }[] = [
  { href: "/", label: "Home", module: null },
  { href: "/jobs", label: "Jobs", module: "jobs" },
  { href: "/partnerships", label: "Partnerships", module: "partnerships" },
  { href: "/contacts", label: "Contacts", module: "contacts" },
  { href: "/visits", label: "Visits", module: "visits" },
  { href: "/campaigns", label: "SAFC", module: "campaigns" },
  { href: "/cards", label: "Cards", module: "cards" },
  { href: "/roster", label: "Roster", module: "roster" },
  { href: "/face-to-face", label: "F2F", module: "face_to_face" },
  { href: "/reports", label: "Reports", module: "reports" },
  { href: "/time-clock", label: "Clock", module: "time_clock" },
  { href: "/settings", label: "Settings", module: "settings" },
];

export default function AppNav({
  isLocalAdmin = false,
  modules = [],
}: {
  isLocalAdmin?: boolean;
  modules?: string[];
}) {
  const pathname = usePathname();
  const visible = ITEMS.filter((i) => i.module === null || modules.includes(i.module));
  // The Local Admin's Home is the admin home (/admin), not the dispatcher's.
  const items = isLocalAdmin
    ? visible.map((i) => (i.href === "/" ? { ...i, href: "/admin" } : i))
    : visible;

  // Longest matching prefix wins, so /partnerships/<id> lights Partnerships
  // without / lighting up on every page.
  const activeHref = items.reduce((best, item) => {
    const match = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
    if (!match) return best;
    return item.href.length > best.length ? item.href : best;
  }, "");

  if (pathname === "/login") return null;

  return (
    <nav
      aria-label="Main"
      className="-mx-3 flex min-w-0 flex-1 gap-1 overflow-x-auto px-3 md:mx-0 md:px-0 [&>*]:shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {items.map((item) => {
        const on = activeHref === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={on ? "page" : undefined}
            className={`rounded-[var(--radius-pill)] px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap ${
              on
                ? "bg-[var(--pill-active-bg)] text-[var(--text)]"
                : "text-[var(--text-muted)] hover:text-[var(--text)]"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
