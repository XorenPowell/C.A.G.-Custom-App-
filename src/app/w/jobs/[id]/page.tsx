import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, phoneDisplay, timeDisplay } from "@/lib/format";
import JobPhotoGallery from "@/components/JobPhotoGallery";
import TakePass from "../../TakePass";
import CrewSeats from "./CrewSeats";
import WorkerJobActions, { type DoneSlide, type MyPhoto } from "./WorkerJobActions";
import { WORKER_LIST_COLUMNS, payLine, seatLine, type WorkerJobRow } from "../../worker-jobs";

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

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-[var(--color-line)] py-1 text-sm">
      <span className="muted shrink-0">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}

// One job, as the worker sees it, with every action they can take on it.
export default async function WorkerJobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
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
  const error = expireError ?? readError ?? membersError;

  if (error) {
    return (
      <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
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

  return (
    <div className="space-y-4">
      <Link href="/w" className="text-sm underline">
        ← My jobs
      </Link>
      <div>
        <h1 className="font-heading text-2xl font-bold">{j.title || j.service || j.job_number}</h1>
        <p className="text-sm">
          {j.worker_status} · {j.job_number}
        </p>
      </div>

      <div className="card card-pad">
        {j.job_date && (
          <Row label="When">
            {dateLongDisplayNoYear(j.job_date)}
            {j.arrival_time ? ` · ${timeDisplay(j.arrival_time)}` : ""}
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
        {pay && <Row label="My pay">{pay}</Row>}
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
          <Row label="Dispatcher">
            {j.dispatcher_name}
            {j.dispatcher_phone ? ` · ${phoneDisplay(j.dispatcher_phone)}` : ""}
          </Row>
        )}
      </div>

      {(j.description || j.site_details || j.needs?.length) && (
        <div className="card card-pad space-y-2 text-sm">
          {j.description && <p className="whitespace-pre-wrap">{j.description}</p>}
          {j.site_details && <p className="whitespace-pre-wrap">{j.site_details}</p>}
          {j.needs?.length ? <p>Needs: {j.needs.join(", ")}</p> : null}
        </div>
      )}

      {j.crew?.length ? (
        <div className="card card-pad text-sm">
          <span className="label">Crew</span>
          {j.crew.map((c, i) => (
            <div key={i}>
              {c.role ? `${c.role}: ` : ""}
              {c.name}
              {c.is_leader ? " (leader)" : ""}
              {c.is_me ? " (you)" : ""}
              {c.phone ? ` · ${phoneDisplay(c.phone)}` : ""}
            </div>
          ))}
        </div>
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
    </div>
  );
}
