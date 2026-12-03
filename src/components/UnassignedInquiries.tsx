import { chicagoTimeLabel } from "@/lib/dates";
import type { DispatchBookOption } from "@/lib/home";
import SetDispatcher from "@/components/SetDispatcher";

export type UnassignedRow = {
  id: string;
  job_id: string;
  customer_name: string | null;
  description: string | null;
  address: string | null;
  service: string;
  received_at: string;
};

/**
 * Website requests that no zone picked up. The Local Admin sends each one to
 * a dispatcher's book. Rows are not links: the Local Admin does not work jobs.
 */
export default function UnassignedInquiries({
  rows,
  books,
}: {
  rows: UnassignedRow[];
  books: DispatchBookOption[];
}) {
  return (
    <div className="card card-pad">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="font-heading flex-1 text-sm font-semibold uppercase tracking-wide">
          Unassigned inquiries
        </h2>
        <span className="badge border-[var(--pill-border)] bg-[var(--pill-bg)] text-[var(--text)]">
          {rows.length}
        </span>
      </div>

      {rows.length === 0 ? (
        <p className="muted text-sm">No unassigned inquiries.</p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {rows.map((r) => (
            <li key={r.id} className="py-2.5">
              <div className="flex flex-col gap-0.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-heading font-semibold">{r.customer_name || r.job_id}</span>
                  <span className="shrink-0 text-xs text-[var(--text-faint)]">
                    {chicagoTimeLabel(r.received_at)}
                  </span>
                </div>
                <div className="line-clamp-2 text-sm text-[var(--text-muted)]">
                  {r.description || r.service}
                </div>
                <div className="truncate text-xs text-[var(--text-faint)]">
                  {r.address || "No address"}
                </div>
              </div>
              <SetDispatcher jobId={r.id} currentBookId={null} books={books} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
