"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import AppNav, { navFor } from "@/components/AppNav";
import { signOut } from "@/app/actions/auth";

/**
 * Brand, persistent nav and sign-out. Rendered once by the root layout.
 * Phones get one glass top bar (back, title, sign-out) and a bottom tab bar
 * from the same nav items. Desktop keeps the top pill row.
 */
export default function AppHeader({
  isLocalAdmin = false,
  modules = [],
}: {
  isLocalAdmin?: boolean;
  modules?: string[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  // Paperwork pages are opened by every role and carry their own Back link.
  if (pathname === "/login" || pathname === "/paperwork" || pathname.startsWith("/paperwork/")) return null;
  // Worker and customer screens have their own header.
  if (
    pathname === "/w" ||
    pathname === "/c" ||
    pathname.startsWith("/w/") ||
    pathname.startsWith("/c/")
  ) {
    return null;
  }

  const { items, activeHref } = navFor(pathname, isLocalAdmin, modules);
  const activeLabel = items.find((i) => i.href === activeHref)?.label ?? "C.A.G.";
  const atHome = pathname === "/" || pathname === "/admin";
  // The job ticket brings its own top bar (back, job id, sign-out), so the
  // staff phone bar steps aside there: never two headers on one screen.
  const ownTopBar = /^\/jobs\/[^/]+$/.test(pathname) && pathname !== "/jobs/new";

  return (
    <>
      {/* Phone: one glass top bar. */}
      {!ownTopBar && (
      <header className="ui-glass sticky top-0 z-30 border-b border-[var(--c-border)] pt-[env(safe-area-inset-top)] md:hidden">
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
          <form action={signOut} className="shrink-0">
            <button type="submit" className="btn btn-sm">
              Sign out
            </button>
          </form>
        </div>
      </header>
      )}

      {/* Desktop: brand, pill row, sign-out. */}
      <header className="ui-glass sticky top-0 z-30 hidden border-b border-[var(--c-border)] md:block">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-6 py-2">
          <Link
            href="/"
            className="font-heading shrink-0 text-[13px] font-bold tracking-[1px] text-[var(--c-muted)] hover:text-[var(--c-text)]"
          >
            C.A.G.
          </Link>
          <AppNav isLocalAdmin={isLocalAdmin} modules={modules} layout="pills" />
          <form action={signOut} className="ml-auto shrink-0">
            <button type="submit" className="btn btn-sm">
              Sign out
            </button>
          </form>
        </div>
      </header>

      {/* Phone: the same items as a bottom tab bar. */}
      <AppNav isLocalAdmin={isLocalAdmin} modules={modules} layout="tabs" />
    </>
  );
}
