import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { homeFor } from "@/lib/roles";
import { signOut } from "@/app/actions/auth";
import TopBar from "@/ui/TopBar";
import ActiveTabBar from "@/ui/ActiveTabBar";
import HideOnPrefix from "@/ui/HideOnPrefix";
import { WORKER_TABS, WORKER_TABS_HIDDEN_ON } from "@/ui/nav";

// The worker's side. Glass top bar with sign-out, bottom tabs from ui/nav.ts.
export default async function WorkerLayout({ children }: { children: React.ReactNode }) {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "worker") redirect(homeFor(profile.role));

  return (
    <div className="min-w-0">
      {/* Job pages bring their own top bar (back, job title). */}
      <HideOnPrefix prefix="/w/jobs/">
        <TopBar
          title={profile.full_name}
          right={
            <form action={signOut}>
              <button type="submit" className="btn btn-sm">
                Sign out
              </button>
            </form>
          }
        />
      </HideOnPrefix>
      <main className="mx-auto w-full min-w-0 max-w-xl px-4 pb-28 pt-4">{children}</main>
      <ActiveTabBar items={WORKER_TABS} label="Worker" hiddenOn={WORKER_TABS_HIDDEN_ON} />
    </div>
  );
}
