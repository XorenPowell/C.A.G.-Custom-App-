import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { signOut } from "@/app/actions/auth";

export default async function LocalAdminHomePage() {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "local_admin") redirect("/");

  return (
    <section className="mx-auto max-w-6xl px-4 pt-5">
      <h1 className="font-heading text-2xl font-bold md:text-3xl">Local Admin</h1>
      <p className="muted mt-1 text-sm">Signed in as {profile.full_name}</p>

      <div className="card card-pad mt-4">
        <div className="label">Admin</div>
        <p className="muted text-sm">Accounts, rates, payouts and settings come next.</p>
      </div>

      <form action={signOut} className="mt-4">
        <button type="submit" className="btn btn-sm">
          Sign out
        </button>
      </form>
    </section>
  );
}
