"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import AppNav, { navFor } from "@/components/AppNav";
import NotificationBell from "@/ui/NotificationBell";
import { ADMIN_TOOLS } from "@/ui/nav";
import { signOut } from "@/app/actions/auth";

/**
 * Brand, persistent nav and sign-out. Rendered once by the root layout.
 * Phones get one glass top bar (back, title, sign-out) and a bottom tab bar
 * from the same nav items. Desktop keeps the top pill row.
 */
export default function AppHeader({
  isLocalAdmin = false,
  modules = [],
  staff = false,
  children,
}: {
  isLocalAdmin?: boolean;
  modules?: string[];
  /** True only for dispatcher and local admin. Other roles draw their own bars. */
  staff?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  // Paperwork pages are opened by every role and carry their own Back link.
  // The content area is the only scroller, on every route, so it is rendered
  // on every branch below and the bars are added around it.
  const content = <div className="app-content">{children}</div>;
  if (!staff) return content;
  if (pathname === "/login" || pathname === "/paperwork" || pathname.startsWith("/paperwork/")) return content;
  // Worker and customer screens have their own header.
  if (
    pathname === "/w" ||
    pathname === "/c" ||
    pathname.startsWith("/w/") ||
    pathname.startsWith("/c/")
  ) {
    return content;
  }

  const { items, activeHref } = navFor(pathname, isLocalAdmin, modules);
  // Admin pages name the tool they are on; "Home" would be the admin home
  // link matched by prefix, which is wrong for these screens.
  const adminLabel = pathname.startsWith("/admin")
    ? (ADMIN_TOOLS.find((t) => pathname === t.href || pathname.startsWith(t.href + "/"))?.label ?? "Admin")
    : null;
  const activeLabel = adminLabel ?? items.find((i) => i.href === activeHref)?.label ?? "C.A.G.";
  const atHome = pathname === "/" || pathname === "/admin";
  // The job ticket brings its own top bar (back, job id, sign-out), so the
  // staff phone bar steps aside there: never two headers on one screen.
  const ownTopBar = /^\/jobs\/[^/]+$/.test(pathname) && pathname !== "/jobs/new";

  return (
    <>
      {/* Phone: one glass top bar. */}
      {!ownTopBar && (
      <header className="ui-glass relative z-30 border-b border-[var(--c-border)] pt-[env(safe-area-inset-top)] md:hidden">
        <div className="mx-auto flex w-full items-center gap-1 px-2 py-1">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center">
            {!atHome && (
              <button
                type="button"
                aria-label="Back"
                onClick={() => router.back()}
                className="flex h-11 w-11 items-center justify-center text-[24px] leading-none text-[var(--c-text)]"
              >
                ‹
              </button>
            )}
          </div>
          <p className="min-w-0 flex-1 truncate text-center text-[17px] font-semibold text-[var(--c-text)]">
            {activeLabel}
          </p>
          <NotificationBell />
          <form action={signOut} className="shrink-0">
            <button type="submit" className="btn btn-sm">
              Sign out
            </button>
          </form>
        </div>
      </header>
      )}

      {/* Desktop: brand, pill row, sign-out. */}
      <header className="ui-glass relative z-30 hidden border-b border-[var(--c-border)] md:block">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-6 py-2">
          <Link
            href="/"
            className="font-heading shrink-0 text-[13px] font-bold tracking-[1px] text-[var(--c-muted)] hover:text-[var(--c-text)]"
          >
            C.A.G.
          </Link>
          <AppNav isLocalAdmin={isLocalAdmin} modules={modules} layout="pills" />
          <div className="ml-auto">
            <NotificationBell />
          </div>
          <form action={signOut} className="shrink-0">
            <button type="submit" className="btn btn-sm">
              Sign out
            </button>
          </form>
        </div>
      </header>

      {content}

      {/* Phone: the same items as a bottom tab bar, in the flow below the content. */}
      <AppNav isLocalAdmin={isLocalAdmin} modules={modules} layout="tabs" />
    </>
  );
}
