"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * Persistent navigation. Same items, same hrefs, same permission checks in
 * every layout: on a phone the items render as a bottom glass tab bar, on
 * desktop as the top pill row.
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

/** The items this account may see, and which one the path is on. */
export function navFor(
  pathname: string,
  isLocalAdmin: boolean,
  modules: string[],
): { items: { href: string; label: string }[]; activeHref: string } {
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
  return { items, activeHref };
}

export default function AppNav({
  isLocalAdmin = false,
  modules = [],
  layout = "pills",
}: {
  isLocalAdmin?: boolean;
  modules?: string[];
  layout?: "pills" | "tabs";
}) {
  const pathname = usePathname();
  if (pathname === "/login") return null;
  const { items, activeHref } = navFor(pathname, isLocalAdmin, modules);

  if (layout === "tabs") {
    return (
      <nav
        aria-label="Main"
        className="ui-glass fixed inset-x-0 bottom-0 z-30 border-t border-[var(--c-border)] pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className="flex gap-1 overflow-x-auto px-2 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {items.map((item) => {
            const on = activeHref === item.href;
            return (
              <li key={item.href} className="shrink-0">
                <Link
                  href={item.href}
                  aria-current={on ? "page" : undefined}
                  className={`flex min-h-12 min-w-[64px] flex-col items-center justify-center rounded-[12px] px-2 text-[11px] font-semibold whitespace-nowrap ${
                    on ? "text-[var(--c-accent)]" : "text-[var(--c-muted)]"
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  }

  return (
    <nav
      aria-label="Main"
      className="-mx-3 hidden min-w-0 flex-1 gap-1 overflow-x-auto px-3 md:mx-0 md:flex md:px-0 [&>*]:shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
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
                ? "bg-[var(--c-pill-on)] text-white"
                : "text-[var(--c-muted)] hover:text-[var(--c-text)]"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
