import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { homeFor } from "@/lib/roles";
import { signOut } from "@/app/actions/auth";
import NotificationBell from "@/ui/NotificationBell";
import TopBar from "@/ui/TopBar";
import ActiveTabBar from "@/ui/ActiveTabBar";
import { CUSTOMER_TABS } from "@/ui/nav";

// The customer's side: three tabs, Home (request a job), My jobs and My account.
export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "customer") redirect(homeFor(profile.role));

  return (
    <div className="min-w-0">
      <TopBar
        title="C.A.G."
        right={
          <div className="flex items-center">
            <NotificationBell href="/c/notifications" />
            <form action={signOut}>
              <button type="submit" className="btn btn-sm">
                Sign out
              </button>
            </form>
          </div>
        }
      />
      <main className="mx-auto w-full min-w-0 max-w-xl px-4 pb-28 pt-4 md:py-10">{children}</main>
      <ActiveTabBar items={CUSTOMER_TABS} label="Customer" />
    </div>
  );
}
