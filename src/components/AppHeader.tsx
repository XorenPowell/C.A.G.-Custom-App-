"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import AppNav from "@/components/AppNav";
import { signOut } from "@/app/actions/auth";

/** Brand, persistent nav and sign-out. Rendered once by the root layout. */
export default function AppHeader({
  isLocalAdmin = false,
  modules = [],
}: {
  isLocalAdmin?: boolean;
  modules?: string[];
}) {
  const pathname = usePathname();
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

  return (
    <header className="ui-glass sticky top-0 z-30 border-b border-[var(--c-border)] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-3 py-2 md:px-6">
        <Link
          href="/"
          className="font-heading shrink-0 text-[13px] font-bold tracking-[1px] text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          C.A.G.
        </Link>
        <AppNav isLocalAdmin={isLocalAdmin} modules={modules} />
        <form action={signOut} className="ml-auto shrink-0">
          <button type="submit" className="btn btn-sm">
            Sign out
          </button>
        </form>
      </div>
    </header>
  );
}
