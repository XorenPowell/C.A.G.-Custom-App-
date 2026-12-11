import { notFound } from "next/navigation";
import Link from "next/link";
import UiTopBar from "@/ui/TopBar";
import { signOut } from "@/app/actions/auth";
import Badge from "@/ui/Badge";
import { Stack } from "@/ui/Layout";
import { statusTone } from "@/ui/display";
import JobForm from "@/components/JobForm";
import { Section } from "@/components/Form";
import CommsActions from "@/components/CommsActions";
import ActivityTrail from "@/components/ActivityTrail";
import LogContact from "@/components/LogContact";
import NextActionCard from "@/components/NextActionCard";
import DeleteJobButton from "./DeleteJobButton";
import { getMyProfile } from "@/lib/profile";
import { getJob, getJobFinancialsOne } from "@/lib/jobs";
import { getJobActivity } from "@/lib/activity";
import { getScheduledForJob } from "@/lib/scheduled";
import PlannedActions from "@/components/PlannedActions";
import JobHistory from "@/components/JobHistory";
import JobRatings from "@/components/JobRatings";
import PaymentLinkField from "@/components/PaymentLinkField";
import { getJobHistory } from "@/lib/job-history";
import { followUpLabel, followUpState } from "@/lib/follow-up";
import { isJobOpen } from "@/lib/types";
import { getEntitiesFull } from "@/lib/entities";
import { getPartnerships } from "@/lib/partnerships";
import { getLists, getSettings, getTemplates, lookup, nameMap, partnershipReferralId } from "@/lib/data";
import { effectiveWorkerPay, netWorkerPay } from "@/lib/calc";
import { dateLongDisplayNoYear, instantDisplay, money, timeDisplay } from "@/lib/format";
import { AFTER, Fact, FlowSpine, NowWorkspace, PHASES, PhaseBar, phaseOf, toneOf } from "./ticket";
import NowDetails from "@/components/NowDetails";
import JobStatusActions from "@/components/JobStatusActions";
import JobPhotoUpload from "@/components/JobPhotoUpload";
import StartReview from "@/components/StartReview";
import JobPhotoGallery from "@/components/JobPhotoGallery";
import { getJobStatuses, getStatusMoves } from "@/lib/job-statuses";
import CrewAssign, { type CrewOffer } from "@/components/CrewAssign";
import TimeChangeCard, { type TimeAnswer } from "@/components/TimeChangeCard";
import { createClient } from "@/lib/supabase/server";
import AutoRefresh from "@/ui/AutoRefresh";
import type { QuoteLine } from "@/app/actions/quote-lines";
import StepBackButton from "@/components/StepBackButton";

/** Where the Local Admin can move a job back to (step_back_target, migration 095). */
const STEP_BACK: Record<string, string> = {
  "Pending deposit": "Assigned",
  Booked: "Pending deposit",
  "On the way": "Booked",
  Working: "On the way",
  "Pending balance": "Working",
};

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const me = await getMyProfile();
  const isLocalAdmin = me?.role === "local_admin";
  const isDispatcher = me?.role === "dispatcher";
  const [job, lists, entities, partnerships, settings, templates, financials, activity] =
    await Promise.all([
      getJob(id),
      getLists(),
      getEntitiesFull(),
      getPartnerships(),
      getSettings(),
      getTemplates(),
      getJobFinancialsOne(id),
      getJobActivity(id),
    ]);
  const planned = await getScheduledForJob(id);
  const history = await getJobHistory(id);
  // The job's payment rows: the older single invoice (link, due date, receipt) and the Square deposit.
  const { data: paymentRows } = await (await createClient())
    .from("customer_payments")
    .select("payment_kind, square_link, pay_url, due_on, receipt_url, status, amount_invoiced, amount_paid")
    .eq("job_id", id)
    .order("created_at", { ascending: false });
  const payment = paymentRows?.find((p) => p.payment_kind === null) ?? null;
  const deposit = paymentRows?.find((p) => p.payment_kind === "deposit") ?? null;
  const balance = paymentRows?.find((p) => p.payment_kind === "balance") ?? null;
  const { data: quoteLines } = await (await createClient())
    .from("job_quote_lines")
    .select("id, catalog_variation_id, name, qty, unit_price_cents, note, sort")
    .eq("job_id", id)
    .order("sort");
  const presets = settings.next_action_presets ?? undefined;

  if (!job) notFound();

  const names = nameMap(lists);
  const jobDue = followUpState(job);
  // A finished job with nothing booked is the correct end state, not a
  // problem to flag in red.
  const jobOpen = isJobOpen(job.status);
  const assigned = job.job_workers
    .filter((w) => !w.released_at)
    .map((w) => {
      const e = entities.find((entity) => entity.id === w.entity_id);
      if (!e) return null;
      return {
        entity_name: e.entity_name,
        poc_name: e.poc_name,
        poc_phone: e.poc_phone,
        is_leader: w.is_leader,
        is_point_of_contact: w.is_point_of_contact,
        // {{pay}} tells a worker what they'll actually receive — net of the
        // transfer fee, not the gross amount billed on the invoice.
        pay: netWorkerPay(
          effectiveWorkerPay({
            pay_type: w.pay_type,
            flat_pay: w.flat_pay,
            regular_hours: w.regular_hours,
            regular_rate: w.regular_rate,
            travel_hours: w.travel_hours,
            travel_rate: w.travel_rate,
            other_hours: w.other_hours,
            other_rate: w.other_rate,
            total_pay_override: w.total_pay_override,
            fees: w.job_worker_fees,
          }),
          settings.transfer_fee_percent,
        ),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const supabase = await createClient();
  // An offer whose clock ran out passes to the next worker before the crew is read.
  const { error: expireError } = await supabase.rpc("expire_offers", { p_job: id });
  const memberIds = job.job_workers
    .filter((w) => !w.released_at && w.crew_member_id)
    .map((w) => w.crew_member_id as string);
  const [statusRows, statusMoves, poolRes, offersRes, membersRes] = await Promise.all([
    getJobStatuses(),
    getStatusMoves(),
    supabase.from("job_pool").select("entity_id, position").eq("job_id", id).order("position"),
    supabase
      .from("job_offers")
      .select("id, entity_id, position, outcome, offered_at, expires_at, opened_at, held_at, hold_minutes, created_at")
      .eq("job_id", id)
      .order("position"),
    // The names of a crew's people sitting in seats (migration 078).
    memberIds.length
      ? supabase.from("crew_members").select("id, name").in("id", memberIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const crewLoadError = expireError ?? poolRes.error ?? offersRes.error ?? membersRes.error;
  const memberName = new Map(
    ((membersRes.data ?? []) as { id: string; name: string }[]).map((m) => [m.id, m.name]),
  );
  // Only the latest run of offers: one run is inserted at once, so it shares created_at.
  const allOffers = (offersRes.data ?? []) as (CrewOffer & { created_at: string })[];
  const latestRun = allOffers.reduce((m, o) => (o.created_at > m ? o.created_at : m), "");
  const offers = allOffers.filter((o) => o.created_at === latestRun);
  const seats = job.job_workers
    .filter((w) => !w.released_at)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((w) => ({
      id: w.id,
      entity_id: w.entity_id,
      is_leader: w.is_leader,
      is_point_of_contact: w.is_point_of_contact,
      online_lead_minutes: w.online_lead_minutes,
      role: w.role,
      member_name: w.crew_member_id ? (memberName.get(w.crew_member_id) ?? "Crew member") : null,
      available_date: w.available_date,
      available_from: w.available_from,
      available_to: w.available_to,
    }));
  const nowSeats = seats
    .filter((s) => s.entity_id)
    .map((s) => {
      const w = job.job_workers.find((x) => x.id === s.id);
      const full = s.member_name ?? entities.find((e) => e.id === s.entity_id)?.entity_name ?? "Worker";
      return {
        id: s.id,
        first_name: full.split(" ")[0],
        hours: !w || w.pay_type === "flat" ? null : Number(w.regular_hours) + Number(w.travel_hours) + Number(w.other_hours),
      };
    });
  const namesRecord = Object.fromEntries(names);
  // Who has answered a new time (migration 084).
  let timeAnswers: TimeAnswer[] = [];
  let timeError: string | null = null;
  if (job.status === "time_changed") {
    const { data: rows, error: tErr } = await supabase
      .from("job_time_confirmations")
      .select("entity_id, status, alt_time")
      .eq("job_id", id);
    timeError = tErr?.message ?? null;
    timeAnswers = ((rows ?? []) as Omit<TimeAnswer, "name">[]).map((r) => ({
      ...r,
      name: entities.find((e) => e.id === r.entity_id)?.entity_name ?? "A worker",
    }));
  }
  const endingStatuses = statusRows.filter((r) => r.is_ending).map((r) => r.code);
  const currentIsClosed = statusRows.find((r) => r.code === job.status)?.is_closed ?? false;
  const labelFor = Object.fromEntries(statusRows.map((r) => [r.code, r.staff_label]));

  // ---------- the ticket's shape: facts, then the job's stages around Now ----------
  const phase = phaseOf(job.status);
  const tone = toneOf(job.status);
  const filledNames = seats
    .filter((s) => s.entity_id)
    .map((s) => s.member_name ?? entities.find((e) => e.id === s.entity_id)?.entity_name ?? "Worker");
  const firstWindow = [...job.job_arrival_windows].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""))[0];
  const whenDate = job.confirmed_arrival_date ?? firstWindow?.date ?? job.arrival_date;
  const timeSet = !!job.confirmed_arrival_time;
  const windowText = firstWindow?.start_time
    ? `window ${timeDisplay(firstWindow.start_time)}${firstWindow.end_time ? `–${timeDisplay(firstWindow.end_time)}` : ""}`
    : "no window yet";
  const stops = (job.addresses ?? []).filter((a) => a && a.trim() !== "");
  const total = financials?.target_total_invoice ?? null;
  const paid = Number(job.total_invoice_paid) || 0;
  const serviceName = lookup(names, job.service_category_id);
  const zoneName = lookup(names, job.zone_id);
  const receipts: (string | null)[] = [
    `Came in ${instantDisplay(job.created_at)}${serviceName ? ` · ${serviceName}` : ""}`,
    total !== null ? `${money(total)} ${job.quote_type === "estimate" ? "estimate" : "quote"} · accepted` : "Quote accepted",
    filledNames.length ? `${filledNames.join(" + ")}${timeSet ? ` · start ${timeDisplay(job.confirmed_arrival_time)}` : ""}` : null,
    deposit?.amount_paid ? `${money(Number(deposit.amount_paid))} paid · booked` : "Booked",
    job.completed_at ? `Finished ${instantDisplay(job.completed_at)}` : "Crew finished",
    paid ? `${money(paid)} paid` : "Paid",
    null,
  ];
  const later = [
    "",
    "Price it and send it. The customer accepts in their account.",
    "Offers go out one worker at a time. The app picks the start time from their availability.",
    "Ask for the deposit, or book without one.",
    "The crew gets reminder texts and works from their phones.",
    "Check the real hours and send the balance.",
    "Rating, payouts, archive.",
  ];
  const tag =
    phase < 0
      ? "ENDED"
      : job.status === "time_changed"
        ? "NEEDS YOU"
        : ["On the way", "Working"].includes(job.status)
          ? "LIVE"
          : `NOW · ${PHASES[phase].toUpperCase()}`;
  // The crew panel and photos sit inside Now while they are the work at hand.
  const crewInNow = job.status === "Quote accepted" || job.status === "Assigned" || job.status === "time_changed";
  const photosInNow = ["On the way", "Working", "Pending balance"].includes(job.status);

  const crewPanel = crewLoadError ? (
    <p role="alert" className="text-sm text-[var(--c-danger)]">
      Could not load the offers: {crewLoadError.message}
    </p>
  ) : (
    <CrewAssign
      jobId={job.id}
      status={job.status}
      seats={seats}
      queuedAt={job.queued_at}
      pool={(poolRes.data ?? []).map((p) => p.entity_id as string)}
      offers={offers}
      entities={entities}
      names={namesRecord}
      serviceCategoryId={job.service_category_id}
      zoneId={job.zone_id}
      leadMin={(settings as { online_lead_minutes_default?: number }).online_lead_minutes_default ?? 15}
    />
  );
  const photosPanel = (
    <>
      <div className="mb-3">
        <JobPhotoUpload jobId={job.id} />
      </div>
      <JobPhotoGallery jobId={job.id} />
    </>
  );
  const crewTitle = `Crew (${seats.filter((s) => s.entity_id).length} of ${seats.length} seats filled)`;

  return (
    <>
      <AutoRefresh seconds={10} />
      <UiTopBar
        title={job.job_id}
        left={
          <Link href="/jobs" aria-label="Back to jobs" className="flex h-11 w-11 items-center justify-center text-[24px] leading-none text-[var(--c-text)]">
            ‹
          </Link>
        }
        right={
          <form action={signOut} className="md:hidden">
            <button type="submit" className="btn btn-sm">
              Sign out
            </button>
          </form>
        }
      />
      <main className="mx-auto w-full min-w-0 max-w-6xl px-4 pb-32 pt-3 md:px-6 md:pt-5">
        {/* A request is Being reviewed the moment staff open it. */}
        {(isDispatcher || isLocalAdmin) && job.status === "Pending review" && <StartReview jobId={job.id} />}

        {/* The four facts, large, and where the job is. */}
        <section className="ui-card !p-0 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))]">
            <div className="min-w-0 px-4 py-3 md:px-5 md:py-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={statusTone(job.status)}>{labelFor[job.status] ?? job.status}</Badge>
                {job.direct_to_worker && <Badge tone="warn">Direct to worker</Badge>}
                {financials?.repeat_customer && <Badge tone="accent">Repeat customer</Badge>}
              </div>
              <h1 className="font-heading mt-2 text-[24px] font-extrabold leading-tight text-[var(--c-text)] md:text-[26px]">
                {serviceName || job.job_id}
              </h1>
              <p className="mt-1 text-[15px] font-semibold text-[var(--c-text)]">
                {job.customer_name || "No name yet"}
                <span className="font-normal text-[var(--c-muted)]">
                  {zoneName ? ` · ${zoneName}` : ""}
                </span>
              </p>
              <p className="mt-1 text-[12.5px] text-[var(--c-muted)]">
                Lead created {instantDisplay(job.created_at)}
                {financials?.week_of ? ` · week of ${financials.week_of} · ${financials.month}` : ""}
              </p>
            </div>
            <Fact
              label="When"
              value={whenDate ? dateLongDisplayNoYear(whenDate) : "No date yet"}
              sub={timeSet ? timeDisplay(job.confirmed_arrival_time) : `Start time not set · ${windowText}`}
              warn={!timeSet && phase >= 0 && phase < 5}
            />
            <Fact
              label="Where"
              value={stops.length ? stops[0].split(",")[0] : "No address yet"}
              sub={stops.length > 1 ? `→ ${stops[stops.length - 1].split(",")[0]} · ${stops.length} stops` : stops.length ? "1 stop" : undefined}
            />
            <Fact
              label="Total"
              value={total !== null ? money(total) : "—"}
              sub={
                paid > 0
                  ? `${money(paid)} paid`
                  : job.quote_type === "estimate"
                    ? "estimate"
                    : undefined
              }
            />
          </div>
          <PhaseBar phase={phase} />
        </section>

        <div className="mt-4 grid min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
          {/* The job's stages, with Now open. */}
          <Stack>
            <FlowSpine
              phase={phase}
              receipts={receipts}
              later={later}
              now={
                <NowWorkspace
                  tag={tag}
                  tone={tone}
                  after={AFTER[job.status]}
                  head={
                    <>
                      <JobStatusActions
                        jobId={job.id}
                        currentStatus={job.status}
                        currentIsClosed={currentIsClosed}
                        moves={statusMoves}
                        labelFor={labelFor}
                        endingStatuses={endingStatuses}
                        hideNowLabel
                      />
                      {isLocalAdmin && STEP_BACK[job.status] && (
                        <StepBackButton jobId={job.id} to={labelFor[STEP_BACK[job.status]] ?? STEP_BACK[job.status]} />
                      )}
                    </>
                  }
                >
                  <NowDetails
                    jobId={job.id}
                    status={job.status}
                    quoteType={job.quote_type}
                    financials={financials}
                    payment={deposit}
                    balance={balance}
                    seats={nowSeats}
                    totalInvoicePaid={Number(job.total_invoice_paid) || 0}
                    completedAt={job.completed_at}
                  />
                  {job.status === "time_changed" &&
                    (timeError ? (
                      <p role="alert" className="text-sm text-[var(--c-danger)]">
                        Could not load the answers to the new time: {timeError}
                      </p>
                    ) : (
                      <TimeChangeCard jobId={job.id} answers={timeAnswers} />
                    ))}
                  {crewInNow && (
                    <div className="min-w-0">
                      <p className="label">{crewTitle}</p>
                      {crewPanel}
                    </div>
                  )}
                  {photosInNow && (
                    <div className="min-w-0">
                      <p className="label">Photos</p>
                      {photosPanel}
                    </div>
                  )}
                </NowWorkspace>
              }
            />

            {!crewInNow && (
              <Section collapsible defaultOpen={false} title={crewTitle}>
                {crewPanel}
              </Section>
            )}
          </Stack>

          {/* The rail: the customer and follow-up, then the paperwork. */}
          <Stack>
            {/* One place for contact: call or text, log what happened and book the
                next call, the planned actions, and the history. */}
            <Section collapsible defaultOpen={jobOpen} title={`Contact and follow-up (${activity.length})`}>
              <CommsActions
                job={{
                  job_id: job.job_id,
                  customer_name: job.customer_name,
                  customer_phone: job.customer_phone,
                  arrival_windows: job.job_arrival_windows.map((w) => ({
                    date: w.date,
                    start_time: w.start_time,
                    end_time: w.end_time,
                  })),
                  confirmed_arrival_date: job.confirmed_arrival_date,
                  confirmed_arrival_time: job.confirmed_arrival_time,
                  estimated_duration_minutes: job.estimated_duration_minutes,
                  addresses: job.addresses,
                  details: job.details,
                  notes: job.notes,
                }}
                serviceCategory={lookup(names, job.service_category_id)}
                zone={lookup(names, job.zone_id)}
                entities={assigned}
                templates={templates}
              />
              <p className="mb-3 mt-1 text-xs text-[var(--c-faint)]">
                Texts fill in from the saved job. Save first if you just changed the time or address.
              </p>

              <div className="mb-3">
                <NextActionCard
                  jobId={job.id}
                  followUpAt={job.follow_up_at}
                  followUpNote={job.follow_up_note}
                  followUpKind={job.follow_up_kind}
                  urgent={!!(job as { follow_up_urgent?: boolean }).follow_up_urgent}
                  tone={jobDue}
                  dueLabel={followUpLabel(job)}
                  emptyLabel={jobOpen ? "nothing booked" : job.status}
                  alarmWhenEmpty={jobOpen}
                  presets={presets}
                >
                  <LogContact
                    jobId={job.id}
                    currentFollowUpAt={job.follow_up_at}
                    currentFollowUpNote={job.follow_up_note}
                    compact
                    presets={presets}
                  />
                </NextActionCard>
              </div>

              <PlannedActions jobId={job.id} actions={planned} presets={presets} />
              <div className="mb-2 border-t border-[var(--c-border)] pt-2">
                <span className="label mb-0">History</span>
              </div>
              <ActivityTrail
                entries={activity}
                emptyHint="Nothing logged yet. Log contact records what was said and books the next call."
              />
            </Section>

            {!photosInNow && (
              <Section collapsible defaultOpen={false} title="Photos">
                {photosPanel}
              </Section>
            )}

            <Section collapsible defaultOpen={false} title="Customer payment link">
              <PaymentLinkField
                jobId={job.id}
                link={payment?.square_link ?? null}
                due={payment?.due_on ?? null}
                receipt={payment?.receipt_url ?? null}
              />
            </Section>

            <Section collapsible defaultOpen={false} title="Customer rating">
              <JobRatings jobId={job.id} />
            </Section>

            <Section collapsible defaultOpen={false} title={`History (${history.rows.length})`}>
              <JobHistory jobId={job.id} rows={history.rows} error={history.error} />
            </Section>
          </Stack>
        </div>

        {/* Every field, folded: the same form as before. */}
        <div className="mt-4">
          <p className="font-heading mb-2 text-[20px] font-extrabold text-[var(--c-text)]">Job details</p>
          <JobForm
            job={job}
            lists={lists}
            entities={entities}
            partnerships={partnerships.map((p) => ({
              id: p.id,
              business_name: p.business_name,
            }))}
            settings={settings}
            partnershipReferralId={partnershipReferralId(lists)}
            quoteLines={(quoteLines ?? []) as QuoteLine[]}
          />

          {isLocalAdmin && <DeleteJobButton id={job.id} jobId={job.job_id} />}
        </div>
      </main>
    </>
  );
}
