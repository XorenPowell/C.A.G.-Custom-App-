import Link from "next/link";
import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import { getDispatchBookOptions } from "@/lib/home";
import { instantDisplay } from "@/lib/format";
import JobSearch from "./JobSearch";
import ReassignJob from "./ReassignJob";

// The Local Admin's own list of every job ticket, in every dispatcher's book
// and the unassigned ones. Search, archived box, and move a job between books.

type Row = {
  id: string;
  job_id: string;
  customer_name: string | null;
  customer_phone: string | null;
  status: string;
  book_id: string | null;
  created_at: string;
};

export default async function AdminJobsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; archived?: string }>;
}) {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "local_admin") redirect("/");

  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const archived = sp.archived === "1";

  const supabase = await createClient();
  let query = supabase
    .from("jobs")
    .select("id, job_id, customer_name, customer_phone, status, book_id, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (!archived) query = query.neq("status", "Archived");
  if (q) {
    const needle = q.replace(/[%,()]/g, "");
    const digits = q.replace(/\D/g, "");
    const parts = [
      `job_id.ilike.%${needle}%`,
      `customer_name.ilike.%${needle}%`,
    ];
    if (digits.length >= 3) parts.push(`customer_phone.ilike.%${digits}%`);
    query = query.or(parts.join(","));
  }

  const [{ data, error }, books] = await Promise.all([query, getDispatchBookOptions()]);
  if (error) {
    return (
      <section className="mx-auto max-w-6xl px-4 pt-5">
        <h1 className="font-heading text-2xl font-bold">All jobs</h1>
        <p role="alert" className="card card-pad mt-4 text-sm text-[var(--color-danger)]">
          Could not load jobs: {error.message}
        </p>
      </section>
    );
  }

  const rows = (data ?? []) as Row[];
  const bookName = new Map(books.map((b) => [b.id, b.owner_name]));

  return (
    <section className="mx-auto max-w-6xl px-4 pt-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h1 className="font-heading text-2xl font-bold md:text-3xl">All jobs</h1>
        <Link href="/admin" className="btn btn-sm">
          Back to Admin
        </Link>
      </div>

      <JobSearch q={q} archived={archived} />

      {rows.length === 0 ? (
        <p className="muted text-sm">No jobs match.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)] card">
          {rows.map((r) => (
            <li key={r.id} className="card-pad flex flex-col gap-2 py-3 md:flex-row md:items-center md:justify-between">
              <Link href={`/jobs/${r.id}`} className="flex min-w-0 flex-col gap-0.5">
                <span className="font-heading font-semibold">
                  {r.job_id} · {r.customer_name || "No name"}
                </span>
                <span className="text-xs text-[var(--text-faint)]">
                  {r.status} · {r.customer_phone || "no phone"} · {instantDisplay(r.created_at)}
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  {r.book_id ? `Dispatcher: ${bookName.get(r.book_id) ?? "unknown"}` : "Unassigned (no zone)"}
                </span>
              </Link>
              <ReassignJob jobId={r.id} currentBookId={r.book_id} books={books} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
