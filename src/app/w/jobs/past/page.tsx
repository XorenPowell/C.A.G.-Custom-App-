import Link from "next/link";
import Card from "@/ui/Card";
import SubBar from "../../SubBar";
import { dateLongDisplay } from "@/lib/format";
import { getMyPastJobs, type PastJob } from "@/lib/worker-money";

export default async function WorkerPastJobsPage() {
  let rows: PastJob[];
  try {
    rows = await getMyPastJobs();
  } catch (e) {
    return (
      <div className="flex flex-col gap-4">
        <SubBar title="Past jobs" back="/w/profile" backLabel="Back to profile" />
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load your past jobs: {e instanceof Error ? e.message : "try again"}
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <SubBar title="Past jobs" back="/w/profile" backLabel="Back to profile" />
      {rows.length === 0 ? (
        <Card className="p-4">
          <p className="muted text-sm">No finished jobs yet.</p>
        </Card>
      ) : (
        <Card className="px-4">
          <ul>
            {rows.map((r, i) => (
              <li key={r.job_id} className={i === rows.length - 1 ? "" : "border-b border-[var(--c-border)]"}>
                <Link href={`/w/jobs/${r.job_id}`} className="flex min-h-14 flex-col justify-center py-2">
                  <span className="truncate text-[16px] font-semibold">{r.title || r.job_number}</span>
                  <span className="muted text-sm">
                    {dateLongDisplay(r.job_date)} · {r.job_number}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
