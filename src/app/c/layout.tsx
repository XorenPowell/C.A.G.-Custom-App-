import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { homeFor } from "@/lib/roles";
import ActiveTabBar from "@/ui/ActiveTabBar";
import { CUSTOMER_TABS } from "@/ui/nav";
import CustomerBackdrop from "@/components/customer/CustomerBackdrop";

// The customer's side: three tabs, Home, My jobs and Account, over the couch photo.
// Each screen draws its own title and back link; sign out lives under Account.
export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "customer") redirect(homeFor(profile.role));

  return (
    <div className="cust-shell min-w-0">
      <CustomerBackdrop />
      <main className="mx-auto w-full min-w-0 max-w-3xl px-4 pb-28 pt-[calc(env(safe-area-inset-top)+20px)] md:py-10">
        {children}
      </main>
      <ActiveTabBar items={CUSTOMER_TABS} label="Customer" />
    </div>
  );
}
