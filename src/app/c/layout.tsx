import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { homeFor } from "@/lib/roles";
import { signOut } from "@/app/actions/auth";
import CustomerTabs from "./CustomerTabs";

// The customer's side: three tabs, Home (request a job), My jobs and My account.
export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "customer") redirect(homeFor(profile.role));

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-[var(--color-line)] bg-[var(--color-surface)]">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3 px-3 py-2 md:px-6">
          <span className="font-heading shrink-0 text-[13px] font-bold tracking-[1px] text-[var(--text-muted)]">
            C.A.G.
          </span>
          <CustomerTabs />
          <form action={signOut} className="ml-auto shrink-0">
            <button type="submit" className="btn btn-sm">
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto w-full max-w-xl px-4 py-6 md:py-10">{children}</main>
    </div>
  );
}
