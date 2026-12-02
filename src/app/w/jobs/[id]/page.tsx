import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, instantDisplay, phoneDisplay, timeDisplay } from "@/lib/format";
import JobPhotoGallery from "@/components/JobPhotoGallery";
import TakePass from "../../TakePass";
import WorkerJobActions from "./WorkerJobActions";
import { WORKER_LIST_COLUMNS, payLine, type WorkerJobRow } from "../../worker-jobs";

type Detail = WorkerJobRow & {
  revealed: boolean;
  customer_name: string | null;
  customer_phone: string | null;
  stop_addresses: string[] | null;
  site_details: string | null;
  description: string | null;
  needs: string[] | null;
  crew: { name: string; is_leader: boolean; is_me: boolean; phone: string | null }[] | null;
  dispatcher_name: string | null;
  dispatcher_phone: string | null;
};

const SLIDE_LABEL: Record<string, string> = {
  online: "On the way",
  arrive: "Arrived",
  leave: "Left",
  complete: "Complete",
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
  const { data, error } = await supabase
    .from("v_worker_jobs")
    .select(
      `${WORKER_LIST_COLUMNS}, revealed, customer_name, customer_phone, stop_addresses, site_details, ` +
        "description, needs, crew, dispatcher_name, dispatcher_phone",
    )
    .eq("job_id", id)
    .maybeSingle();

  if (error) {
    return (
      <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
        Could not load this job: {error.message}
      </p>
    );
  }
  if (!data) notFound();
  const j = data as unknown as Detail;

  let slides: { kind: string; occurred_at: string; stop_position: number | null }[] = [];
  let slideError: string | null = null;
  if (j.my_job_worker_id) {
    const res = await supabase
      .from("job_slides")
      .select("kind, occurred_at, stop_position")
      .eq("job_worker_id", j.my_job_worker_id)
      .order("occurred_at");
    slides = res.data ?? [];
    slideError = res.error?.message ?? null;
  }

  const pay = payLine(j);
  // Hourly jobs with stops are tracked stop by stop. A flat job is just Arrived, then Complete.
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
        <Row label="Seats">
          {j.seats_taken} of {j.seats_needed}
        </Row>
        {pay && <Row label="My pay">{pay}</Row>}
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
              {c.name}
              {c.is_leader ? " (leader)" : ""}
              {c.is_me ? " (you)" : ""}
              {c.phone ? ` · ${phoneDisplay(c.phone)}` : ""}
            </div>
          ))}
        </div>
      ) : null}

      {!j.on_crew && (j.offer_outcome === "offered" || j.worker_status === "Open board") && (
        <TakePass jobId={j.job_id} canPass={j.offer_outcome === "offered"} />
      )}

      {j.on_crew && (
        <>
          {slideError && (
            <p role="alert" className="text-sm text-[var(--color-danger)]">
              Could not load your steps: {slideError}
            </p>
          )}
          {slides.length > 0 && (
            <div className="card card-pad text-sm">
              {slides.map((s, i) => (
                <Row
                  key={i}
                  label={`${SLIDE_LABEL[s.kind] ?? s.kind}${s.stop_position !== null ? ` · stop ${s.stop_position + 1}` : ""}`}
                >
                  {instantDisplay(s.occurred_at)}
                </Row>
              ))}
            </div>
          )}
          <WorkerJobActions
            jobId={j.job_id}
            status={j.status}
            done={slides.map((s) => ({ kind: s.kind, stop_position: s.stop_position }))}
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
