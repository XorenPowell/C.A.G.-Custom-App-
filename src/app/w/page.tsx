import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, instantDisplay, timeDisplay } from "@/lib/format";
import TakePass from "./TakePass";
import ProfileTasks from "@/components/ProfileTasks";
import { WORKER_LIST_COLUMNS, payLine, type WorkerJobRow } from "./worker-jobs";

function JobCard({ j, action }: { j: WorkerJobRow; action?: React.ReactNode }) {
  const pay = payLine(j);
  return (
    <li className="card card-pad">
      <Link href={`/w/jobs/${j.job_id}`} className="block">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-heading font-semibold">{j.title || j.service || j.job_number}</span>
          <span className="shrink-0 text-xs text-[var(--text-faint)]">{j.job_number}</span>
        </div>
        <div className="mt-1 text-sm">
          {j.worker_status}
          {j.zone ? ` · ${j.zone}` : ""}
          {` · ${j.seats_taken} of ${j.seats_needed} seats`}
        </div>
        {j.job_date && (
          <div className="muted text-sm">
            {dateLongDisplayNoYear(j.job_date)}
            {j.arrival_time ? ` · ${timeDisplay(j.arrival_time)}` : ""}
          </div>
        )}
        {pay && <div className="mono text-sm">{pay}</div>}
        {j.offer_outcome === "offered" && !j.on_crew && j.expires_at && (
          <div className="muted text-xs">Offer open until {instantDisplay(j.expires_at)}</div>
        )}
      </Link>
      {action}
    </li>
  );
}

// The worker's home: offers to me, the open board, and the jobs I am on.
export default async function WorkerHomePage() {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("v_worker_jobs")
    .select(WORKER_LIST_COLUMNS)
    .order("job_date", { ascending: true, nullsFirst: false });

  if (error) {
    return (
      <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
        Could not load your jobs: {error.message}
      </p>
    );
  }

  const rows = (data ?? []) as unknown as WorkerJobRow[];
  const offers = rows.filter((j) => !j.on_crew && j.offer_outcome === "offered");
  const board = rows.filter((j) => !j.on_crew && j.worker_status === "Open board");
  const mine = rows.filter((j) => j.on_crew);

  return (
    <div className="space-y-6">
      {/* Paperwork to sign stays at the top until it is done. */}
      <ProfileTasks hideWhenEmpty />
      {offers.length > 0 && (
        <section>
          <h2 className="font-heading mb-2 text-lg font-bold">Offers</h2>
          <ul className="space-y-3">
            {offers.map((j) => (
              <JobCard key={j.job_id} j={j} action={<TakePass jobId={j.job_id} canPass />} />
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="font-heading mb-2 text-lg font-bold">Open board</h2>
        {board.length === 0 ? (
          <p className="muted text-sm">No open jobs.</p>
        ) : (
          <ul className="space-y-3">
            {board.map((j) => (
              <JobCard key={j.job_id} j={j} action={<TakePass jobId={j.job_id} canPass={false} />} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="font-heading mb-2 text-lg font-bold">My jobs</h2>
        {mine.length === 0 ? (
          <p className="muted text-sm">You are not on any jobs.</p>
        ) : (
          <ul className="space-y-3">
            {mine.map((j) => (
              <JobCard key={j.job_id} j={j} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
