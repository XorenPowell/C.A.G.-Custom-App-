import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import { instantDisplay } from "@/lib/format";
import SendPaperworkForm, { type Account } from "./SendPaperworkForm";

// The Local Admin sends PDFs for review and signature, and sees every request
// and whether it has been signed yet.

type Request = {
  id: string;
  profile_id: string;
  title: string;
  sent_at: string;
  signed_name: string | null;
  signed_at: string | null;
  status: string;
};

export default async function AdminPaperworkPage() {
  const me = await getMyProfile();
  if (!me) redirect("/login");
  if (me.role !== "local_admin") redirect("/");

  const supabase = await createClient();
  // Read every profile once: the form picks from them, and the list needs the
  // names of accounts that may since have been deactivated.
  const [{ data: profiles, error: profilesError }, { data: requests, error: requestsError }] =
    await Promise.all([
      supabase.from("profiles").select("id, role, status, full_name").order("full_name"),
      supabase
        .from("paperwork_requests")
        .select("id, profile_id, title, sent_at, signed_name, signed_at, status")
        .order("sent_at", { ascending: false })
        .limit(200),
    ]);

  const error = profilesError ?? requestsError;
  if (error) {
    return (
      <section className="mx-auto max-w-6xl px-4 pt-5">
        <h1 className="font-heading text-2xl font-bold md:text-3xl">Paperwork</h1>
        <p role="alert" className="card card-pad mt-4 text-sm text-[var(--color-danger)]">
          Could not load paperwork: {error.message}
        </p>
      </section>
    );
  }

  const all = profiles ?? [];
  const nameOf = new Map(all.map((p) => [p.id, p.full_name as string]));
  const accounts: Account[] = all
    .filter((p) => p.status === "active" && p.role !== "local_admin")
    .map((p) => ({ id: p.id as string, full_name: p.full_name as string, role: p.role as string }));
  const rows = (requests ?? []) as Request[];

  return (
    <section className="mx-auto w-full min-w-0 max-w-6xl px-4 pt-5">
      <h1 className="font-heading text-2xl font-bold md:text-3xl">Paperwork</h1>
      <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
        <div className="card card-pad min-w-0">
          <h2 className="font-heading font-semibold">Send a document</h2>
          <p className="muted mt-1 text-sm">It shows up as a task for that person until they sign.</p>
          <div className="mt-3">
            <SendPaperworkForm accounts={accounts} />
          </div>
        </div>

        <div className="min-w-0">
          <h2 className="font-heading mb-2 font-semibold">Sent</h2>
          {rows.length === 0 ? (
            <p className="muted text-sm">Nothing sent yet.</p>
          ) : (
            <ul className="space-y-3">
              {rows.map((r) => (
                <li key={r.id} className="card card-pad min-w-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-heading min-w-0 break-words font-semibold">{r.title}</span>
                    <span className="shrink-0 text-xs text-[var(--text-faint)]">
                      {r.status === "signed" ? "Signed" : "Pending"}
                    </span>
                  </div>
                  <div className="mt-1 text-sm">{nameOf.get(r.profile_id) ?? "Unknown account"}</div>
                  <div className="muted mt-1 text-sm">Sent {instantDisplay(r.sent_at)}</div>
                  {r.status === "signed" ? (
                    <div className="mt-1 text-sm">
                      Signed by {r.signed_name} on {instantDisplay(r.signed_at)}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
