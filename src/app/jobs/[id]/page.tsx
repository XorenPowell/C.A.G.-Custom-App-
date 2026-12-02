import { notFound } from "next/navigation";
import TopBar from "@/components/TopBar";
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
import { followUpLabel, followUpState } from "@/lib/follow-up";
import { isJobOpen } from "@/lib/types";
import { getEntitiesFull } from "@/lib/entities";
import { getPartnerships } from "@/lib/partnerships";
import { getLists, getSettings, getTemplates, lookup, nameMap, partnershipReferralId } from "@/lib/data";
import { effectiveWorkerPay, netWorkerPay } from "@/lib/calc";
import { instantDisplay } from "@/lib/format";
import JobStatusActions from "@/components/JobStatusActions";
import JobPhotoUpload from "@/components/JobPhotoUpload";
import StartReview from "@/components/StartReview";
import JobPhotoGallery from "@/components/JobPhotoGallery";
import { getJobStatuses, getStatusMoves } from "@/lib/job-statuses";
import CrewAssign, { type CrewOffer } from "@/components/CrewAssign";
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
  const [statusRows, statusMoves, poolRes, offersRes] = await Promise.all([
    getJobStatuses(),
    getStatusMoves(),
    supabase.from("job_pool").select("entity_id, position").eq("job_id", id).order("position"),
    supabase
      .from("job_offers")
      .select("id, entity_id, position, outcome, offered_at, expires_at, created_at")
      .eq("job_id", id)
      .order("position"),
  ]);
  const crewLoadError = poolRes.error ?? offersRes.error;
  // Only the latest run of offers: one run is inserted at once, so it shares created_at.
  const allOffers = (offersRes.data ?? []) as (CrewOffer & { created_at: string })[];
  const latestRun = allOffers.reduce((m, o) => (o.created_at > m ? o.created_at : m), "");
  const offers = allOffers.filter((o) => o.created_at === latestRun);
  const seatsTaken = job.job_workers.filter((w) => !w.released_at).length;
  const currentIsClosed = statusRows.find((r) => r.code === job.status)?.is_closed ?? false;
  const labelFor = Object.fromEntries(statusRows.map((r) => [r.code, r.staff_label]));

  return (
    <>
      <TopBar title={job.job_id} back="/jobs" backLabel="Jobs" />
      <main className="page max-w-3xl">
        <p className="mb-2 text-sm font-semibold">
          Lead created:{" "}
          <span className="text-[var(--color-accent)]">{instantDisplay(job.created_at)}</span>
        </p>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="badge border-[var(--color-line)]">{job.status}</span>
          {job.direct_to_worker && (
            <span className="badge border-[var(--color-accent)] text-[var(--color-accent)]">
              DIRECT TO WORKER
            </span>
          )}
          {financials?.repeat_customer && (
            <span className="badge border-[var(--color-accent)] text-[var(--color-accent)]">
              Repeat customer
            </span>
          )}
          {financials?.week_of && (
            <span className="muted text-xs">
              week of {financials.week_of} · {financials.month}
            </span>
          )}
        </div>

        {isDispatcher && job.status === "Pending review" && <StartReview jobId={job.id} />}

        <JobStatusActions
          jobId={job.id}
          currentStatus={job.status}
          currentIsClosed={currentIsClosed}
          moves={statusMoves}
          labelFor={labelFor}
        />

        <Section collapsible title={`Assign crew (${seatsTaken} of ${job.seats_needed})`}>
          {crewLoadError ? (
            <p role="alert" className="text-sm text-[var(--color-danger)]">
              Could not load the offers: {crewLoadError.message}
            </p>
          ) : (
            <CrewAssign
              jobId={job.id}
              status={job.status}
              seatsNeeded={job.seats_needed}
              seatsTaken={seatsTaken}
              queuedAt={job.queued_at}
              pool={(poolRes.data ?? []).map((p) => p.entity_id as string)}
              offers={offers}
              workers={entities
                .filter((e) => e.status === "Active")
                .map((e) => ({ id: e.id, name: e.entity_name }))}
            />
          )}
        </Section>

        {/* Jobs leak the same way partnerships do: a deposit paid, then two
            weeks of silence before the work starts. Same card, same rules. */}
        <div className="mb-3">
          <NextActionCard
            jobId={job.id}
            followUpAt={job.follow_up_at}
            followUpNote={job.follow_up_note}
            followUpKind={job.follow_up_kind}
            tone={jobDue}
            dueLabel={followUpLabel(job)}
            emptyLabel={jobOpen ? "nothing booked" : job.status}
            alarmWhenEmpty={jobOpen}
            presets={presets}
          >
            {jobOpen ? (
              <p className="note">
                Chasing a deposit and confirming arrival are different calls — say which
                in <strong>What for</strong> so the queue tells you why it is ringing.
                This card saves on its own; the Save at the bottom is for the job itself.
              </p>
            ) : (
              <p className="note">
                This job is {job.status.toLowerCase()}, so no follow-up is expected. Book
                one anyway to chase a review or check in later and it will appear in your
                calls like any other.
              </p>
            )}
            <div className="mt-3">
              <LogContact
                jobId={job.id}
                currentFollowUpAt={job.follow_up_at}
                currentFollowUpNote={job.follow_up_note}
                compact
                presets={presets}
              />
            </div>
          </NextActionCard>
        </div>

        <Section collapsible title="Photos">
          <div className="mb-3">
            <JobPhotoUpload jobId={job.id} />
          </div>
          <JobPhotoGallery jobId={job.id} />
        </Section>

        <Section collapsible title={`Activity (${activity.length})`}>
          <PlannedActions jobId={job.id} actions={planned} presets={presets} />
          <div className="mb-2 border-t border-[var(--color-line)] pt-2">
            <span className="label mb-0">History</span>
          </div>
          <ActivityTrail
            entries={activity}
            emptyHint="Nothing logged yet. Log contact records what was said and books the next call."
          />
        </Section>

        {/* Communication actions resolve templates against the saved record. */}
        <Section collapsible title="Communication">
          <div>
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
            <p className="muted mt-2 text-xs">
              Templates resolve against the saved job — save first if you have just
              changed the time or address.
            </p>
          </div>
        </Section>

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
      </main>
    </>
  );
}
