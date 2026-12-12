import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, instantDisplay, timeDisplay } from "@/lib/format";
import TakePass from "./TakePass";
import ProfileTasks from "@/components/ProfileTasks";
import { getMyRemovedJobs } from "@/lib/worker-money";
import { WORKER_LIST_COLUMNS, payLine, type WorkerJobRow } from "./worker-jobs";
import AutoRefresh from "@/ui/AutoRefresh";
import { workerStage, type StageTone } from "./worker-stage";

const STAGE_PILL: Record<StageTone, string> = {
  offer: "bg-[#0f1b2e] text-white",
  wait: "bg-[rgba(232,163,61,0.18)] text-[#7a4f10]",
  info: "bg-[var(--c-accent-soft)] text-[var(--c-accent)]",
  go: "bg-[rgba(31,157,97,0.14)] text-[#14683f]",
  bad: "bg-[rgba(200,64,47,0.12)] text-[#a3301f]",
};

function JobCard({ j, action }: { j: WorkerJobRow; action?: React.ReactNode }) {
  const pay = payLine(j);
  const stage = workerStage(j);
  return (
    <li className="card card-pad">
      <Link href={`/w/jobs/${j.job_id}`} className="block">
        <div className="flex items-baseline justify-between gap-3">
          <span className="font-heading font-semibold">{j.title || j.service || j.job_number}</span>
          <span className="shrink-0 text-xs text-[var(--text-faint)]">{j.job_number}</span>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-1 text-sm">
          <span className={`rounded-full px-2 py-0.5 text-[12px] font-bold ${STAGE_PILL[stage.tone]}`}>{stage.short}</span>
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
          <div className="text-xs font-semibold">Open it before {instantDisplay(j.expires_at)}</div>
        )}
      </Link>
      {action}
    </li>
  );
}

// The worker's home: offers to me, the open board, and the jobs I am on.
export default async function WorkerHomePage() {
  const supabase = await createClient();
  // Offers whose clock ran out pass to the next worker before the list is read.
  const { error: expireError } = await supabase.rpc("expire_my_offers");
  const { data, error: readError } = await supabase
    .from("v_worker_jobs")
    .select(WORKER_LIST_COLUMNS)
    .order("job_date", { ascending: true, nullsFirst: false });

  const error = expireError ?? readError;
  if (error) {
    return (
      <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
        Could not load your jobs: {error.message}
      </p>
    );
  }

  const removed = await getMyRemovedJobs();
  const rows = (data ?? []) as unknown as WorkerJobRow[];
  const offers = rows.filter((j) => !j.on_crew && j.offer_outcome === "offered");
  const board = rows.filter((j) => !j.on_crew && j.worker_status === "Open board");
  const mine = rows.filter((j) => j.on_crew);

  return (
    <div className="space-y-6">
      <AutoRefresh seconds={8} />
      {/* Paperwork to sign stays at the top until it is done. */}
      <ProfileTasks hideWhenEmpty />
      <Link href="/w/earnings" className="card card-pad flex min-h-11 items-center justify-between text-[16px] font-semibold">
        Earnings
        <span aria-hidden className="muted">›</span>
      </Link>
      {removed.error && (
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load your changes: {removed.error}
        </p>
      )}
      {removed.rows.length > 0 && (
        <section>
          <h2 className="font-heading mb-2 text-lg font-bold">Changes</h2>
          <ul className="space-y-3">
            {removed.rows.map((r) => (
              <li key={r.job_id} className="card card-pad text-sm">
                <Link href={`/w/jobs/${r.job_id}`} className="block">
                  <span className="font-semibold">
                    You were taken off {r.title || r.job_number}
                    {r.job_date ? `, ${dateLongDisplayNoYear(r.job_date)}` : ""}
                  </span>
                  {r.reason && <span className="muted block">{r.reason}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {offers.length > 0 && (
        <section>
          <h2 className="font-heading mb-2 text-lg font-bold">Offers</h2>
          <ul className="space-y-3">
            {offers.map((j) => (
              <JobCard
                key={j.job_id}
                j={j}
                action={
                  <Link href={`/w/jobs/${j.job_id}`} className="btn btn-primary mt-2 w-full">
                    Open the offer
                  </Link>
                }
              />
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
              <JobCard key={j.job_id} j={j} action={
                  <TakePass
                    jobId={j.job_id}
                    canPass={false}
                    windows={j.arrival_windows ?? []}
                    seats={j.open_seats ?? []}
                    feePercent={j.transfer_fee_percent}
                  />
                } />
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
