import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { homeFor } from "@/lib/roles";
import { signOut } from "@/app/actions/auth";

// The worker's side. Plain for now: every action is here so the whole job can
// be run; the real worker app design comes later.
export default async function WorkerLayout({ children }: { children: React.ReactNode }) {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "worker") redirect(homeFor(profile.role));

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-[var(--color-line)] bg-[var(--color-surface)]">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-3 py-2 md:px-6">
          <Link href="/w" className="font-heading shrink-0 text-[13px] font-bold tracking-[1px] text-[var(--text-muted)]">
            C.A.G.
          </Link>
          <span className="truncate text-sm">{profile.full_name}</span>
          <Link href="/w/crew" className="btn btn-sm shrink-0">
            My crew
          </Link>
          <form action={signOut} className="ml-auto shrink-0">
            <button type="submit" className="btn btn-sm">
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl px-4 py-6">{children}</main>
    </div>
  );
}
