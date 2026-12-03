import { getJobRatings } from "@/lib/customer-ticket";
import { money } from "@/lib/format";
import Card from "@/ui/Card";

/**
 * What the customer said about the crew: stars, tags, comment and tip.
 * Mount on the staff ticket: <JobRatings jobId={job.id} />. Shows nothing
 * until the customer has rated; a failed load says so.
 */
export default async function JobRatings({ jobId }: { jobId: string }) {
  const { rows, error } = await getJobRatings(jobId);
  if (error) {
    return (
      <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
        Could not load the ratings: {error}
      </p>
    );
  }
  if (rows.length === 0) return null;
  const tip = rows[0].tip;
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="font-heading text-[18px] font-bold text-[var(--c-text)]">Customer rating</h2>
      <ul className="flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.job_worker_id} className="flex flex-col gap-1 border-t border-[var(--c-border)] pt-3 first:border-t-0 first:pt-0">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[15px] font-semibold text-[var(--c-text)]">{r.worker_name}</span>
              <span className="mono text-[15px] text-[var(--c-text)]" aria-label={`${r.stars} out of 5 stars`}>
                {"★".repeat(r.stars)}
                <span className="text-[var(--c-muted)]">{"★".repeat(5 - r.stars)}</span>
              </span>
            </div>
            {r.tags.length > 0 && <p className="text-[13px] text-[var(--c-muted)]">{r.tags.join(" · ")}</p>}
            {r.comment && <p className="text-[14px] text-[var(--c-text)]">{r.comment}</p>}
          </li>
        ))}
      </ul>
      {tip != null && tip > 0 && (
        <p className="text-[14px] text-[var(--c-muted)]">Tip they plan to pay in Square: {money(tip)}</p>
      )}
    </Card>
  );
}
