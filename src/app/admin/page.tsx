import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { signOut } from "@/app/actions/auth";
import { createClient } from "@/lib/supabase/server";

type Count = { value: number | null; error: string | null };

// Counts one table. Errors are returned, not hidden, so the page can show them.
async function count(table: string, filter?: (q: any) => any): Promise<Count> {
  const supabase = await createClient();
  let query = supabase.from(table).select("id", { count: "exact", head: true });
  if (filter) query = filter(query);
  const { count: n, error } = await query;
  return { value: error ? null : (n ?? 0), error: error ? error.message : null };
}

export default async function AdminHubPage() {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "local_admin") redirect("/");

  const [unassigned, books, zones, accounts] = await Promise.all([
    count("jobs", (q) => q.is("book_id", null)),
    count("dispatch_books"),
    count("dispatch_zones"),
    count("profiles"),
  ]);

  const tiles: { label: string; sub: string; c: Count; alert: boolean }[] = [
    {
      label: "Unassigned requests",
      sub: "outside every zone, only you see these",
      c: unassigned,
      alert: (unassigned.value ?? 0) > 0,
    },
    { label: "Dispatch books", sub: "one per dispatcher", c: books, alert: false },
    { label: "Zones drawn", sub: "one per dispatcher", c: zones, alert: false },
    { label: "Accounts", sub: "logins on the system", c: accounts, alert: false },
  ];

  return (
    <section className="mx-auto max-w-6xl px-4 pt-5">
      <h1 className="font-heading text-2xl font-bold md:text-3xl">Admin home</h1>
      <p className="muted mt-1 text-sm">Highest-level settings for the business.</p>

      <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="card card-pad">
            <div className="label">{t.label}</div>
            {t.c.error ? (
              <p role="alert" className="text-sm font-semibold text-[var(--color-danger)]">
                Could not count: {t.c.error}
              </p>
            ) : (
              <div
                className={`font-heading text-[27px] font-extrabold leading-tight ${
                  t.alert ? "text-[var(--color-danger)]" : ""
                }`}
              >
                {t.c.value}
              </div>
            )}
            <div className="text-xs text-[var(--text-faint)]">{t.sub}</div>
          </div>
        ))}
      </div>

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
