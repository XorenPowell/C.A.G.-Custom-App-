import { notFound } from "next/navigation";
import Link from "next/link";
import UiTopBar from "@/ui/TopBar";
import { signOut } from "@/app/actions/auth";
import Card from "@/ui/Card";
import Badge from "@/ui/Badge";
import StatusTrack from "@/ui/StatusTrack";
import { Grid2, Stack } from "@/ui/Layout";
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
import { instantDisplay } from "@/lib/format";
import NowDetails from "@/components/NowDetails";
import JobStatusActions from "@/components/JobStatusActions";
import JobPhotoUpload from "@/components/JobPhotoUpload";
import StartReview from "@/components/StartReview";
import JobPhotoGallery from "@/components/JobPhotoGallery";
import { getJobStatuses, getStatusMoves } from "@/lib/job-statuses";
import CrewAssign, { type CrewOffer } from "@/components/CrewAssign";
import TimeChangeCard, { type TimeAnswer } from "@/components/TimeChangeCard";
import { createClient } from "@/lib/supabase/server";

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
  // The customer payment link, due date and receipt (customer_payments, newest row).
  const { data: payment } = await (await createClient())
    .from("customer_payments")
    .select("square_link, due_on, receipt_url, status, amount_invoiced, amount_paid")
    .eq("job_id", id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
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
  const booked = !["Pending review", "Being reviewed", "Quoted", "Quote accepted", "Assigned", "Pending deposit"].includes(job.status);
  const arrivalDates = booked
    ? [job.confirmed_arrival_date].filter((d): d is string => !!d)
    : job.job_arrival_windows.map((w) => w.date).filter((d): d is string => !!d);
  const endingStatuses = statusRows.filter((r) => r.is_ending).map((r) => r.code);
  const crewOpen = ["Quote accepted", "Assigned"].includes(job.status);
  const photosOpen = ["On the way", "Working", "Pending balance"].includes(job.status);
  const currentIsClosed = statusRows.find((r) => r.code === job.status)?.is_closed ?? false;
  const labelFor = Object.fromEntries(statusRows.map((r) => [r.code, r.staff_label]));

  // The track is the live path, ending with its first closed status (Completed).
  // Ending statuses (Cancelled, Lost…) and anything after that step stay off it.
  const liveRows = statusRows.filter((r) => !r.is_ending && r.code !== "time_changed");
  const firstClosed = liveRows.findIndex((r) => r.is_closed);
  const trackRows = firstClosed >= 0 ? liveRows.slice(0, firstClosed + 1) : liveRows;
  const statusSteps = trackRows.map((r) => ({ key: r.code, label: r.staff_label }));
  const statusIndex = trackRows.findIndex((r) => r.code === job.status);
  const currentRow = statusRows.find((r) => r.code === job.status);
  const currentEnded = !!currentRow && statusIndex < 0 && (currentRow.is_ending || currentRow.is_closed);

  return (
    <>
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
        <Stack>
          <p className="text-[14px] font-semibold text-[var(--c-muted)]">
            Lead created:{" "}
            <span className="text-[var(--c-accent)]">{instantDisplay(job.created_at)}</span>
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={statusTone(job.status)}>{job.status}</Badge>
            {job.direct_to_worker && <Badge tone="warn">Direct to worker</Badge>}
            {financials?.repeat_customer && <Badge tone="accent">Repeat customer</Badge>}
            {financials?.week_of && (
              <span className="text-[13px] text-[var(--c-faint)]">
                week of {financials.week_of} · {financials.month}
              </span>
            )}
          </div>

          {currentEnded ? (
            <div className="flex flex-col gap-2 opacity-40">
              <StatusTrack steps={statusSteps} current={null} />
              <p className="text-[13px] font-semibold text-[var(--c-muted)]">
                Ended · {labelFor[job.status] ?? job.status}
              </p>
            </div>
          ) : statusIndex >= 0 ? (
            <div className="flex flex-col gap-2">
              <StatusTrack steps={statusSteps} current={job.status} />
              <p className="text-[13px] font-semibold text-[var(--c-muted)]">
                Step {statusIndex + 1} of {statusSteps.length} · {labelFor[job.status] ?? job.status}
              </p>
            </div>
          ) : null}
        </Stack>

        <Grid2 className="mt-4 items-start">
          <Stack>
            {/* A request is Being reviewed the moment staff open it. */}
            {(isDispatcher || isLocalAdmin) && job.status === "Pending review" && <StartReview jobId={job.id} />}

            <Card className="flex flex-col gap-3">
              <JobStatusActions
                jobId={job.id}
                currentStatus={job.status}
                currentIsClosed={currentIsClosed}
                moves={statusMoves}
                labelFor={labelFor}
                endingStatuses={endingStatuses}
              />
              <NowDetails
                jobId={job.id}
                status={job.status}
                quoteType={job.quote_type}
                financials={financials}
                payment={payment}
                seats={nowSeats}
                totalInvoicePaid={Number(job.total_invoice_paid) || 0}
                completedAt={job.completed_at}
              />
            </Card>

            {job.status === "time_changed" &&
              (timeError ? (
                <p role="alert" className="text-sm text-[var(--c-danger)]">
                  Could not load the answers to the new time: {timeError}
                </p>
              ) : (
                <TimeChangeCard jobId={job.id} answers={timeAnswers} />
              ))}

            <Section collapsible defaultOpen={crewOpen || job.status === "time_changed"} title={`Crew (${seats.filter((s) => s.entity_id).length} of ${seats.length} seats filled)`}>
              {crewLoadError ? (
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
                  arrivalDates={arrivalDates}
                  leadMin={(settings as { online_lead_minutes_default?: number }).online_lead_minutes_default ?? 15}
                />
              )}
            </Section>
          </Stack>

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

            <Section collapsible defaultOpen={false} title={`History (${history.rows.length})`}>
              <JobHistory jobId={job.id} rows={history.rows} error={history.error} />
            </Section>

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

            <Section collapsible defaultOpen={photosOpen} title="Photos">
              <div className="mb-3">
                <JobPhotoUpload jobId={job.id} />
              </div>
              <JobPhotoGallery jobId={job.id} />
            </Section>
          </Stack>
        </Grid2>

        <div className="mt-4">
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
        />

        {isLocalAdmin && <DeleteJobButton id={job.id} jobId={job.job_id} />}
        </div>
      </main>
    </>
  );
}
