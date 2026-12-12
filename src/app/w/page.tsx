import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, instantDisplay, money, timeDisplay } from "@/lib/format";
import TakePass from "./TakePass";
import ProfileTasks from "@/components/ProfileTasks";
import { getMyRemovedJobs } from "@/lib/worker-money";
import { WORKER_LIST_COLUMNS, payLine, type WorkerJobRow } from "./worker-jobs";
import AutoRefresh from "@/ui/AutoRefresh";
import { workerStage, type StageTone } from "./worker-stage";
import WeekStrip, { type StripDay } from "./WeekStrip";
import { earningTotals, getMyEarnings, getMyUnavailable } from "@/lib/worker-money";
import { getMyProfile } from "@/lib/profile";
import { ENDED_STATUSES } from "@/ui/display";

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

const chicago = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dowOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const dayNum = (iso: string) => Number(iso.slice(8));
const shortTime = (t: string | null) => (t ? timeDisplay(t).replace(":00", "") : null);
const left = (iso: string) => Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));

/** One tappable line: when, what, where, and the pay on the right. */
function Row({ j, note }: { j: WorkerJobRow; note: string }) {
  return (
    <li>
      <Link href={`/w/jobs/${j.job_id}`} className="card card-pad flex min-h-14 items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] text-[var(--c-muted)]">
            {[j.job_date ? dateLongDisplayNoYear(j.job_date) : null, shortTime(j.arrival_time), note].filter(Boolean).join(" · ")}
          </span>
          <span className="block truncate text-[16px] font-semibold">{j.title || j.service || j.job_number}</span>
          {j.zone && <span className="block text-[13px] text-[var(--c-muted)]">{j.zone}</span>}
        </span>
        <span className="mono shrink-0 text-[16px] font-bold">{payLine(j)}</span>
      </Link>
    </li>
  );
}

// The worker's home: my week, the next job, offers to me, the open board.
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

  const [removed, me, blocks, earnings] = await Promise.all([
    getMyRemovedJobs(),
    getMyProfile(),
    getMyUnavailable().catch(() => []),
    getMyEarnings().then(earningTotals).catch(() => null),
  ]);
  const rows = (data ?? []) as unknown as WorkerJobRow[];
  const offers = rows.filter((j) => !j.on_crew && j.offer_outcome === "offered");
  const board = rows.filter((j) => !j.on_crew && j.worker_status === "Open board");
  const mine = rows.filter((j) => j.on_crew && !ENDED_STATUSES.includes(j.status) && j.status !== "Completed");

  const today = chicago(new Date());
  const monday = addDays(today, -((dowOf(today) + 6) % 7));
  const days: StripDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    // Whole-day blocks only: a repeating weekday, or a date range.
    const block = blocks.find(
      (b) =>
        !b.start_time &&
        (b.weekday !== null ? b.weekday === dowOf(date) : !!b.on_date && b.on_date <= date && date <= (b.end_date ?? b.on_date)),
    );
    const single = block && block.weekday === null && block.on_date === date && (!block.end_date || block.end_date === date);
    return {
      date,
      letter: "MTWTFSS"[i],
      num: dayNum(date),
      today: date === today,
      booked: mine.some((j) => j.job_date?.slice(0, 10) === date),
      off: !!block,
      blockId: single ? block.id : null,
    };
  });

  const next = mine.find((j) => j.job_date && j.job_date.slice(0, 10) >= today);
  const away = next?.job_date ? Math.round((Date.parse(next.job_date.slice(0, 10)) - Date.parse(today)) / 86_400_000) : 0;
  const stage = next ? workerStage(next) : null;
  const dayOf = next && away === 0 && ["Booked", "On the way", "Working"].includes(next.status);
  const later = mine.filter((j) => j !== next);
  const first = me?.full_name.trim().split(" ")[0];

  return (
    <div className="space-y-3">
      <AutoRefresh seconds={8} />
      {/* Paperwork to sign stays at the top until it is done. */}
      <ProfileTasks hideWhenEmpty />
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          {first && <p className="text-[15px] text-[var(--c-muted)]">Hey {first}</p>}
          <h1 className="font-heading text-[28px] font-extrabold leading-[1.15] tracking-[-0.4px]">My week</h1>
        </div>
        <Link href="/w/earnings" className="shrink-0 py-1 text-right">
          <span className="mono block text-[20px] font-bold leading-tight">{earnings ? money(earnings.week) : "-"}</span>
          <span className="block text-[12px] text-[var(--c-muted)]">earned this week ›</span>
        </Link>
      </div>

      <WeekStrip days={days} />
      <p className="text-[12px] text-[var(--c-muted)]">Tap a day to mark it &quot;can&apos;t work&quot;. Dot = booked.</p>

      {removed.error && (
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load your changes: {removed.error}
        </p>
      )}
      {removed.rows.map((r) => (
        <Link key={r.job_id} href={`/w/jobs/${r.job_id}`} className="card card-pad block text-sm">
          <span className="font-semibold">
            You were taken off {r.title || r.job_number}
            {r.job_date ? `, ${dateLongDisplayNoYear(r.job_date)}` : ""}
          </span>
          {r.reason && <span className="muted block">{r.reason}</span>}
        </Link>
      ))}

      {next && stage && (
        <Link href={dayOf ? `/w/jobs/${next.job_id}?day=1` : `/w/jobs/${next.job_id}`} className="card card-pad block">
          <span className="flex items-center justify-between gap-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--c-muted)]">
            <span>Next · {away === 0 ? "today" : away === 1 ? "tomorrow" : `in ${away} days`}</span>
            <span className={`rounded-full px-2 py-0.5 text-[12px] normal-case tracking-normal ${STAGE_PILL[stage.tone]}`}>{stage.short}</span>
          </span>
          <span className="mt-1 block text-[18px] font-bold">
            {[shortTime(next.arrival_time), next.title || next.service || next.job_number].filter(Boolean).join(" · ")}
          </span>
          <span className="block text-[14px] text-[var(--c-muted)]">
            {[next.zone, `${next.seats_taken} of ${next.seats_needed} on the crew`, payLine(next)].filter(Boolean).join(" · ")}
          </span>
          {dayOf && <span className="btn btn-primary ui-btn-md mt-2 w-full">Open job day</span>}
        </Link>
      )}

      {offers.length > 0 && (
        <section>
          <h2 className="mb-1.5 flex items-center justify-between font-heading text-[17px] font-bold">
            Offers for you
            <span className="rounded-full bg-[var(--c-accent-soft)] px-2 py-0.5 text-[12px] text-[var(--c-accent)]">{offers.length} new</span>
          </h2>
          <ul className="space-y-2">
            {offers.map((j) => (
              <Row key={j.job_id} j={j} note={j.expires_at ? `${left(j.expires_at)} min left` : ""} />
            ))}
          </ul>
        </section>
      )}

      {board.length > 0 && (
        <section>
          <h2 className="mb-1.5 font-heading text-[17px] font-bold">Open board</h2>
          <ul className="space-y-2">
            {board.map((j) => (
              <JobCard
                key={j.job_id}
                j={j}
                action={
                  <TakePass
                    jobId={j.job_id}
                    canPass={false}
                    windows={j.arrival_windows ?? []}
                    seats={j.open_seats ?? []}
                    feePercent={j.transfer_fee_percent}
                  />
                }
              />
            ))}
          </ul>
        </section>
      )}

      {later.length > 0 && (
        <section>
          <h2 className="mb-1.5 font-heading text-[17px] font-bold">Later</h2>
          <ul className="space-y-2">
            {later.map((j) => (
              <Row key={j.job_id} j={j} note={workerStage(j).short} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
