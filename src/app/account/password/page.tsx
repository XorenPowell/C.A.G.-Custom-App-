import { signOut } from "@/app/actions/auth";
import AccountShell from "@/components/account/AccountShell";
import { PasswordForm } from "@/components/account/AccountForms";
import { getMyProfile } from "@/lib/profile";
import { homeFor } from "@/lib/roles";
import { accountHomeFor } from "@/lib/account";
import { redirect } from "next/navigation";

// Change password. With ?first=1 (a new account) this is the only page that opens
// until the person has chosen their own password (see proxy.ts).
export default async function AccountPasswordPage({ searchParams }: { searchParams: Promise<{ first?: string }> }) {
  const { first } = await searchParams;
  const me = await getMyProfile();
  if (!me) redirect("/login");
  const isFirst = first === "1";
  return (
    <AccountShell title={isFirst ? "Choose your password" : "Change password"} back={isFirst ? "/account/password?first=1" : accountHomeFor(me.role)}>
      {isFirst && (
        <p className="text-[15px]">Welcome. Pick a password of your own before you start. You will use it every time you sign in.</p>
      )}
      <section className="card card-pad">
        <PasswordForm first={isFirst} home={homeFor(me.role)} />
      </section>
      {isFirst && (
        <form action={signOut}>
          <button type="submit" className="btn ui-btn-md w-full">
            Sign out
          </button>
        </form>
      )}
    </AccountShell>
  );
}
