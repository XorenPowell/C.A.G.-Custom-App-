import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { signOut } from "@/app/actions/auth";

export default async function AdminHubPage() {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "local_admin") redirect("/");

  return (
    <section className="mx-auto max-w-6xl px-4 pt-5">
      <h1 className="font-heading text-2xl font-bold md:text-3xl">Admin</h1>
      <p className="muted mt-1 text-sm">Highest-level settings for the business.</p>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <Link href="/admin/accounts" className="card card-pad block">
          <div className="font-heading text-base font-bold">Accounts</div>
          <p className="muted mt-1 text-sm">Create logins, set roles, deactivate.</p>
        </Link>
        <Link href="/admin/presets" className="card card-pad block">
          <div className="font-heading text-base font-bold">Presets</div>
          <p className="muted mt-1 text-sm">Modules each role can use.</p>
        </Link>
        <Link href="/admin/request-form" className="card card-pad block">
          <div className="font-heading text-base font-bold">Request form</div>
          <p className="muted mt-1 text-sm">The questions on the website&apos;s job form.</p>
        </Link>
        <Link href="/admin/zones" className="card card-pad block">
          <div className="font-heading text-base font-bold">Zones</div>
          <p className="muted mt-1 text-sm">Draw each dispatcher's area on the map.</p>
        </Link>
      </div>

      <form action={signOut} className="mt-4">
        <button type="submit" className="btn btn-sm">
          Sign out
        </button>
      </form>
    </section>
  );
}
