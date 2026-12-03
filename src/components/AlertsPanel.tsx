import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { instantDisplay } from "@/lib/format";
import AlertButton from "@/components/AlertButtons";

type AlertRow = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  job_id: string | null;
  created_at: string;
};

/**
 * My unread alerts (migration 074): a request with no dispatcher, a worker
 * asking for time, offers running out. Each stays until I mark it read.
 * Shows nothing when there are none.
 */
export default async function AlertsPanel() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from("alerts")
    .select("id, kind, title, body, job_id, created_at")
    .eq("profile_id", user.id)
    .is("read_at", null)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return (
      <p role="alert" className="card card-pad mb-3 text-sm text-[var(--color-danger)]">
        Could not load your alerts: {error.message}
      </p>
    );
  }
  const rows = (data ?? []) as AlertRow[];
  if (rows.length === 0) return null;

  return (
    <section className="card mb-3 border-[var(--color-warn)]">
      <div className="section-title flex items-center justify-between gap-2">
        <span>Alerts ({rows.length})</span>
        {rows.length > 1 && <AlertButton label="Clear all" />}
      </div>
      <ul className="divide-y divide-[var(--color-line)]">
        {rows.map((a) => (
          <li key={a.id} className="card-pad flex items-start justify-between gap-3 py-2 text-sm">
            <div className="min-w-0">
              {a.job_id ? (
                <Link href={`/jobs/${a.job_id}`} className="font-semibold underline">
                  {a.title}
                </Link>
              ) : (
                <span className="font-semibold">{a.title}</span>
              )}
              {a.body && <div className="muted text-xs">{a.body}</div>}
              <div className="text-xs text-[var(--text-faint)]">{instantDisplay(a.created_at)}</div>
            </div>
            <AlertButton alertId={a.id} label="Done" />
          </li>
        ))}
      </ul>
    </section>
  );
}
