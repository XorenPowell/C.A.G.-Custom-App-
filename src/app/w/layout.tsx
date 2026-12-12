import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { homeFor } from "@/lib/roles";
import { signOut } from "@/app/actions/auth";
import ActiveTabBar from "@/ui/ActiveTabBar";
import { WORKER_TABS, WORKER_SUBPAGE_PREFIXES } from "@/ui/nav";
import NotificationBell from "@/ui/NotificationBell";
import WorkerBar from "./WorkerBar";

// The worker's side: dark tokens over the blurred user backdrop. Glass top bar with sign-out, bottom tabs from ui/nav.ts.
export default async function WorkerLayout({ children }: { children: React.ReactNode }) {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "worker") redirect(homeFor(profile.role));

  return (
    <div className="worker-dark min-w-0">
      {/* Sub-pages bring their own top bar (back arrow, title); WorkerBar steps aside there. */}
      <WorkerBar
        name={profile.full_name}
        right={
          <div className="flex items-center">
            <NotificationBell href="/w/notifications" />
            <form action={signOut}>
              <button type="submit" className="btn btn-sm">
                Sign out
              </button>
            </form>
          </div>
        }
      />
      <main className="mx-auto w-full min-w-0 max-w-xl px-4 pb-28 pt-4">{children}</main>
      <ActiveTabBar items={WORKER_TABS} label="Worker" hiddenOn={WORKER_SUBPAGE_PREFIXES} />
    </div>
  );
}
