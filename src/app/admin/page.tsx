import AlertsPanel from "@/components/AlertsPanel";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { signOut } from "@/app/actions/auth";
import { getLists } from "@/lib/data";
import { lookup, nameMap } from "@/lib/lists";
import { getDispatchBookOptions, getNewRequests } from "@/lib/home";
import UnassignedInquiries from "@/components/UnassignedInquiries";
import AutoRefresh from "@/ui/AutoRefresh";

// The Local Admin's home. Unassigned website requests first, then the settings.
export default async function AdminHubPage() {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "local_admin") redirect("/");

  const [lists, requests, books] = await Promise.all([
    getLists(),
    getNewRequests({ unassignedOnly: true }),
    getDispatchBookOptions(),
  ]);
  const names = nameMap(lists);

  return (
    <section className="mx-auto max-w-6xl px-4 pt-5">
      <AutoRefresh seconds={15} />
      <h1 className="font-heading text-2xl font-bold md:text-3xl">Home</h1>
      <p className="muted mt-1 text-sm">Highest-level settings for the business.</p>

      <div className="mt-4">
        <AlertsPanel />
      </div>

      <div className="mt-4">
        <UnassignedInquiries
          books={books}
          rows={requests.map((r) => ({
            id: r.id,
            job_id: r.job_id,
            customer_name: r.customer_name,
            description: r.description,
            address: r.address,
            service: lookup(names, r.service_category_id),
            received_at: r.received_at,
          }))}
        />
      </div>

      <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
        <Link href="/jobs" className="card card-pad block">
          <div className="font-heading text-base font-bold">All jobs</div>
          <p className="muted mt-1 text-sm">Every job in every book. Filter by dispatcher, move a job to another one.</p>
        </Link>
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
          <p className="muted mt-1 text-sm">Draw each dispatcher&apos;s area on the map.</p>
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
