import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, phoneDisplay, timeDisplay } from "@/lib/format";
import JobPhotoGallery from "@/components/JobPhotoGallery";
import TakePass from "../../TakePass";
import Card from "@/ui/Card";
import TopBar from "@/ui/TopBar";
import { signOut } from "@/app/actions/auth";
import Badge from "@/ui/Badge";
import KeyValue from "@/ui/KeyValue";
import { Stack } from "@/ui/Layout";
import CrewSeats from "./CrewSeats";
import NewTimeCard from "./NewTimeCard";
import WorkerJobActions, { type DoneSlide, type MyPhoto } from "./WorkerJobActions";
import { WORKER_LIST_COLUMNS, payLine, seatLine, type WorkerJobRow } from "../../worker-jobs";
import AutoRefresh from "@/ui/AutoRefresh";
import StageBanner from "../../StageBanner";
import { workerStage } from "../../worker-stage";

type Detail = WorkerJobRow & {
  my_available_date: string | null;
  my_available_from: string | null;
  my_available_to: string | null;
  revealed: boolean;
  customer_name: string | null;
  customer_phone: string | null;
  stop_addresses: string[] | null;
  site_details: string | null;
  description: string | null;
  needs: string[] | null;
  crew: { name: string; role: string | null; is_leader: boolean; is_me: boolean; phone: string | null }[] | null;
  dispatcher_name: string | null;
  dispatcher_phone: string | null;
};

/** One detail row. Shows nothing when there is no value. */
function Row({ label, children, last = false }: { label: string; children: React.ReactNode; last?: boolean }) {
  return <KeyValue label={label} value={children} last={last} />;
}

// One job, as the worker sees it, with every action they can take on it.
export default async function WorkerJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ day?: string }>;
}) {
  const { id } = await params;
  const { day } = await searchParams;
  const supabase = await createClient();
  // An offer whose clock ran out passes on before the page is read.
  const { error: expireError } = await supabase.rpc("expire_offers", { p_job: id });
  const { data: timing } = await supabase
    .from("v_app_settings")
    .select("need_time_default_minutes, need_time_max_minutes")
    .maybeSingle();
  const { data, error: readError } = await supabase
    .from("v_worker_jobs")
    .select(
      `${WORKER_LIST_COLUMNS}, revealed, customer_name, customer_phone, stop_addresses, site_details, ` +
        "description, needs, crew, dispatcher_name, dispatcher_phone, my_available_date, my_available_from, my_available_to",
    )
    .eq("job_id", id)
    .maybeSingle();
  // A crew's people on file: how many seats it can take, and who can come.
  const { data: crewMembers, error: membersError } = await supabase
    .from("crew_members")
    .select("id, name")
    .eq("active", true)
    .order("name");
  // My answer to a new time, when the job is waiting on one (migration 084).
  const { data: timeRow, error: timeError } = await supabase
    .from("job_time_confirmations")
    .select("status, alt_time")
    .eq("job_id", id)
    .maybeSingle();
  const error = expireError ?? readError ?? membersError ?? timeError;

  if (error) {
    return (
      <p role="alert" className="ui-card text-sm text-[var(--c-danger)]">
        Could not load this job: {error.message}
      </p>
    );
  }
  if (!data) notFound();
  const j = data as unknown as Detail;

  let slides: DoneSlide[] = [];
  let photos: MyPhoto[] = [];
  let slideError: string | null = null;
  if (j.my_job_worker_id) {
    const [slideRes, photoRes] = await Promise.all([
      supabase
        .from("job_slides")
        .select("kind, occurred_at, stop_position")
        .eq("job_worker_id", j.my_job_worker_id)
        .order("occurred_at"),
      supabase
        .from("job_photos")
        .select("kind, stop_position, taken_at")
        .eq("job_worker_id", j.my_job_worker_id)
        .order("taken_at"),
    ]);
    slides = slideRes.data ?? [];
    photos = photoRes.data ?? [];
    slideError = slideRes.error?.message ?? photoRes.error?.message ?? null;
  }

  const pay = payLine(j);
  // Hourly jobs with stops are tracked stop by stop. A flat job is Arrived, an After photo, then Complete.
  const stopLabels = Array.from({ length: j.stop_count }, (_, i) => {
    const address = j.revealed ? j.stop_addresses?.[i] : null;
    return address ? `Stop ${i + 1}: ${address}` : `Stop ${i + 1}`;
  });
  const byStop = j.quote_type !== "fixed" && j.stop_count > 0;

  // Job day: one step per screen, nothing else.
  if (day && j.on_crew) {
    return (
      <>
        <AutoRefresh seconds={8} />
        <WorkerJobActions jobId={j.job_id} status={j.status} slides={slides} photos={photos} stops={stopLabels} byStop={byStop} focus />
      </>
    );
  }

  return (
    <Stack>
      <AutoRefresh seconds={8} />
      <div className="-mx-4 -mt-4">
        <TopBar
          title={j.offer_outcome === "offered" ? "Job offer" : "My job"}
          left={
            <Link href="/w" aria-label="Back to my jobs" className="flex h-11 w-11 items-center justify-center text-[24px] leading-none text-[var(--c-text)]">
              ‹
            </Link>
          }
          right={
            <form action={signOut}>
              <button type="submit" className="btn btn-sm">
                Sign out
              </button>
            </form>
          }
        />
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-[30px] font-extrabold leading-[1.18] tracking-[-0.45px] text-[var(--c-text)]">
          {j.title || j.service || j.job_number}
        </h1>
        <p className="text-[15px] text-[var(--c-muted)]">{j.job_number}</p>
      </div>

      <StageBanner stage={workerStage(j)} />

      {j.status === "time_changed" && j.on_crew && timeRow && (
        <NewTimeCard
          jobId={j.job_id}
          when={`${j.job_date ? dateLongDisplayNoYear(j.job_date) : ""}${j.arrival_time ? `, ${timeDisplay(j.arrival_time)}` : ""}`}
          answer={timeRow.status as "pending" | "yes" | "no"}
          altTime={timeRow.alt_time}
        />
      )}

      {j.on_crew && j.be_online_by && (
        <Card className="flex flex-col gap-0.5">
          <span className="text-[12px] font-semibold uppercase tracking-[0.72px] text-[var(--c-muted)]">Be online by</span>
          <span className="font-heading text-[40px] font-extrabold leading-[1.18] tracking-[-0.6px] text-[var(--c-text)]">
            {new Date(j.be_online_by).toLocaleTimeString("en-US", {
              hour: "numeric",
              minute: "2-digit",
              timeZone: "America/Chicago",
            })}
          </span>
        </Card>
      )}

      {j.on_crew && (j.my_is_leader || j.my_is_point_of_contact) && (
        <Card className="text-[15px] text-[var(--c-text)]">
          {j.my_is_leader && <p>You&apos;re the crew leader.</p>}
          {j.my_is_point_of_contact && (
            <p>You&apos;re the point of contact: you keep in touch with the customer.</p>
          )}
        </Card>
      )}

      {pay && (
        <Card className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[12px] font-semibold uppercase tracking-[0.72px] text-[var(--c-muted)]">
              {j.on_crew ? "My pay" : "Your pay"}
            </span>
            <span className="font-heading text-[40px] font-extrabold leading-[1.18] tracking-[-0.6px] text-[var(--c-text)]">
              {pay}
            </span>
          </div>
          {j.on_crew && j.my_seat_role && <Badge tone="accent">{j.my_seat_role} seat</Badge>}
        </Card>
      )}

      <Card className="!px-4 !py-1">
        {j.job_date && (
          <Row label="When">
            {dateLongDisplayNoYear(j.job_date)}
            {j.on_crew && !j.time_set && !["On the way", "Working", "Pending balance", "Completed"].includes(j.status)
              ? " · start time not set yet"
              : j.arrival_time
                ? ` · ${timeDisplay(j.arrival_time)}${j.arrival_end_time ? ` – ${timeDisplay(j.arrival_end_time)}` : ""}`
                : ""}
          </Row>
        )}
        {j.zone && <Row label="Area">{j.zone}</Row>}
        {j.on_crew && j.my_available_date && (
          <Row label="I'm available">
            {dateLongDisplayNoYear(j.my_available_date)}
            {j.my_available_from ? `, ${timeDisplay(j.my_available_from)}` : ""}
            {j.my_available_to ? ` – ${timeDisplay(j.my_available_to)}` : ""}
          </Row>
        )}
        <Row label="Seats">
          {j.seats_taken} of {j.seats_needed}
          {j.on_crew && j.my_crew_seats?.length ? ` · ${j.my_crew_seats.length + 1} are your crew's` : ""}
        </Row>
        {j.on_crew && j.my_seat_role && <Row label="My seat">{j.my_seat_role}</Row>}
        {!j.on_crew && (j.open_seats?.length ?? 0) > 0 && (
          <Row label="Open seats">
            {(j.open_seats ?? []).map((st) => (
              <div key={st.id}>
                {st.role || "Seat"} · {seatLine(st, j.transfer_fee_percent)}
              </div>
            ))}
          </Row>
        )}
        {j.revealed && j.customer_name && <Row label="Customer">{j.customer_name}</Row>}
        {j.revealed && j.customer_phone && (
          <Row label="Phone">
            <a href={`tel:${j.customer_phone}`} className="underline">
              {phoneDisplay(j.customer_phone)}
            </a>
          </Row>
        )}
        {j.revealed && j.stop_addresses?.length ? (
          <Row label="Address">
            {j.stop_addresses.map((a) => (
              <div key={a}>{a}</div>
            ))}
          </Row>
        ) : null}
        {j.dispatcher_name && (
          <Row label="Dispatcher" last>
            {j.dispatcher_name}
            {j.dispatcher_phone ? ` · ${phoneDisplay(j.dispatcher_phone)}` : ""}
          </Row>
        )}
      </Card>

      {(j.description || j.site_details || j.needs?.length) && (
        <Card className="flex flex-col gap-3">
          <p className="font-heading text-[20px] font-bold tracking-[-0.3px] text-[var(--c-text)]">About the job</p>
          {j.description && <p className="whitespace-pre-wrap text-[15px] text-[var(--c-text)]">{j.description}</p>}
          {j.site_details && <p className="whitespace-pre-wrap text-[15px] text-[var(--c-text)]">{j.site_details}</p>}
          {j.needs?.length ? (
            <div className="flex flex-wrap gap-2">
              {j.needs.map((n) => (
                <Badge key={n} tone="neutral">
                  {n}
                </Badge>
              ))}
            </div>
          ) : null}
        </Card>
      )}

      {j.crew?.length ? (
        <Card className="flex flex-col gap-2 text-[15px]">
          <span className="text-[12px] font-semibold uppercase tracking-[0.72px] text-[var(--c-muted)]">Crew</span>
          {j.crew.map((c, i) => (
            <div key={i}>
              {c.role ? `${c.role}: ` : ""}
              {c.name}
              {c.is_leader ? " (leader)" : ""}
              {c.is_me ? " (you)" : ""}
              {c.phone ? ` · ${phoneDisplay(c.phone)}` : ""}
            </div>
          ))}
        </Card>
      ) : null}

      {!j.on_crew && (j.offer_outcome === "offered" || j.worker_status === "Open board") && (
        <TakePass
          jobId={j.job_id}
          canPass={j.offer_outcome === "offered"}
          expiresAt={j.offer_outcome === "offered" ? j.expires_at : null}
          opens={j.offer_outcome === "offered"}
          opened={!!j.offer_opened_at}
          held={!!j.offer_held_at}
          windows={j.arrival_windows ?? []}
          holdDefault={timing?.need_time_default_minutes ?? 3}
          holdMax={timing?.need_time_max_minutes ?? 10}
          seats={j.open_seats ?? []}
          feePercent={j.transfer_fee_percent}
          summary={{
            pay,
            when: j.job_date ? `${dateLongDisplayNoYear(j.job_date)}${j.arrival_time ? `, ${timeDisplay(j.arrival_time).replace(":00", "")}` : ""}` : null,
            where: j.zone,
            crew: `${j.seats_taken} of ${j.seats_needed}`,
            job: j.title || j.service || j.job_number,
          }}
        />
      )}

      {j.on_crew && j.my_entity_kind && j.my_entity_kind !== "individual" && (
        <CrewSeats
          jobId={j.job_id}
          canFill={j.status === "Quote accepted"}
          openSeats={j.open_seats ?? []}
          myCrewSeats={j.my_crew_seats ?? []}
          members={crewMembers ?? []}
        />
      )}

      {j.on_crew && (
        <>
          {slideError && (
            <p role="alert" className="text-sm text-[var(--color-danger)]">
              Could not load your steps: {slideError}
            </p>
          )}
          <WorkerJobActions
            jobId={j.job_id}
            status={j.status}
            slides={slides}
            photos={photos}
            stops={stopLabels}
            byStop={byStop}
          />
          <div>
            <span className="label">My photos</span>
            <JobPhotoGallery jobId={j.job_id} />
          </div>
        </>
      )}
    </Stack>
  );
}
