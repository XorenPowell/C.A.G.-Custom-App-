import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, money, timeDisplay } from "@/lib/format";
import { acceptQuote, saveFirstName } from "./actions";

type CustomerJob = {
  job_id: string;
  job_number: string;
  title: string | null;
  service: string | null;
  status: string;
  status_label: string;
  job_date: string | null;
  arrival_time: string | null;
  quote_type: "fixed" | "estimate" | null;
  quote_fixed_total: number | null;
  quote_hourly_rate: number | null;
  quote_min_hours: number | null;
  quote_est_hours: number | null;
  quote_seats: number | null;
  quote_crew_pay: number | null;
  quote_other_costs: number | null;
  quote_commission_percent: number | null;
  quote_commission: number | null;
  quote_pos_fee_percent: number | null;
  quote_pos_fee: number | null;
  quote_cag_fee: number | null;
  quote_total: number | null;
  quote_accepted_at: string | null;
  agreement_signed: boolean;
  /** Once booked: each crew member's first name and vehicles (v_customer_jobs). */
  crew: { first_name: string; vehicles: string[] | null }[] | null;
};

const QUOTE_COLUMNS =
  "quote_type, quote_fixed_total, quote_hourly_rate, quote_min_hours, quote_est_hours, quote_seats, " +
  "quote_crew_pay, quote_other_costs, quote_commission_percent, quote_commission, " +
  "quote_pos_fee_percent, quote_pos_fee, quote_cag_fee, quote_total, quote_accepted_at, agreement_signed";

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "font-semibold" : ""}`}>
      <span>{label}</span>
      <span className="mono">{value}</span>
    </div>
  );
}

/** The quote as pay plus fees, the same figures the dispatcher's ticket uses. */
function Quote({ j, agreementBody }: { j: CustomerJob; agreementBody: string | null }) {
  const seats = j.quote_seats ?? 1;
  const perEntity =
    j.quote_type === "fixed"
      ? `${money(j.quote_fixed_total ?? 0)} flat`
      : `${money(j.quote_hourly_rate ?? 0)}/hr · min ${j.quote_min_hours ?? 0} hrs · est ${j.quote_est_hours ?? 0} hrs`;

  return (
    <div className="mt-3 border-t border-[var(--color-line)] pt-2 text-sm">
      <div className="font-semibold">{j.quote_type === "fixed" ? "Quote" : "Estimate"}</div>
      <div className="muted mb-1 text-xs">
        Crew pay: {perEntity}{seats > 1 ? ` × ${seats}` : ""}
      </div>
      <Line label="Crew pay" value={money(j.quote_crew_pay ?? 0)} />
      {(j.quote_other_costs ?? 0) !== 0 && (
        <Line label="Other costs" value={money(j.quote_other_costs ?? 0)} />
      )}
      <Line label={`Commission (${j.quote_commission_percent ?? 0}%)`} value={money(j.quote_commission ?? 0)} />
      <Line label={`POS fee (${j.quote_pos_fee_percent ?? 0}%)`} value={money(j.quote_pos_fee ?? 0)} />
      <Line label="CAG fee" value={money(j.quote_cag_fee ?? 0)} />
      <Line
        label={j.quote_type === "fixed" ? "Total" : "Estimated total"}
        value={money(j.quote_total ?? 0)}
        strong
      />

      {j.status === "Quoted" && (
        <form action={acceptQuote} className="mt-3 space-y-2">
          <input type="hidden" name="job_id" value={j.job_id} />
          {!j.agreement_signed && agreementBody && (
            <>
              <details className="text-xs">
                <summary className="cursor-pointer">Customer agreement</summary>
                <p className="mt-1 whitespace-pre-wrap">{agreementBody}</p>
              </details>
              <div className="field">
                <label className="label" htmlFor={`sign_${j.job_id}`}>
                  Full name (signs the customer agreement)
                </label>
                <input id={`sign_${j.job_id}`} name="signed_name" required className="input" autoComplete="name" />
              </div>
            </>
          )}
          <button type="submit" className="btn btn-primary w-full">Accept quote</button>
        </form>
      )}
    </div>
  );
}

// My jobs: every job whose phone number matches this account's verified phone.
// Linking runs first, so a job sent after sign-in still shows up here.
export default async function CustomerJobsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error: pageError } = await searchParams;
  const supabase = await createClient();

  const { error: linkError } = await supabase.rpc("link_my_jobs");
  const { data: needsName } = await supabase.rpc("my_needs_first_name");
  const { data, error } = await supabase
    .from("v_customer_jobs")
    .select(`job_id, job_number, title, service, status, status_label, job_date, arrival_time, crew, ${QUOTE_COLUMNS}`)
    .order("job_date", { ascending: false, nullsFirst: false });
  const { data: agreement, error: agreementError } = await supabase
    .from("agreement_texts")
    .select("body")
    .eq("kind", "customer")
    .lte("effective_from", new Date().toISOString().slice(0, 10))
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  const failure = linkError ?? error ?? agreementError;
  if (failure) {
    return (
      <div className="space-y-4">
        <h1 className="font-heading text-2xl font-bold">My jobs</h1>
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load your jobs: {failure.message}
        </p>
      </div>
    );
  }

  const jobs = (data ?? []) as unknown as CustomerJob[];

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-2xl font-bold">My jobs</h1>
      {pageError ? (
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">{pageError}</p>
      ) : null}
      {needsName === true ? (
        <form action={saveFirstName} className="card card-pad space-y-3">
          <p className="text-sm">Your job needs your first name before we can send it on.</p>
          <div className="field">
            <label className="label" htmlFor="first_name">First name</label>
            <input id="first_name" name="first_name" required className="input" autoComplete="given-name" />
          </div>
          <button type="submit" className="btn btn-primary w-full">Save name</button>
        </form>
      ) : null}
      {jobs.length === 0 ? (
        <p className="muted text-sm">No jobs yet.</p>
      ) : (
        <ul className="space-y-3">
          {jobs.map((j) => (
            <li key={j.job_id} className="card card-pad">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-heading font-semibold">{j.title || j.service || j.job_number}</span>
                <span className="shrink-0 text-xs text-[var(--text-faint)]">{j.job_number}</span>
              </div>
              <div className="mt-1 text-sm">{j.status_label}</div>
              {j.crew?.length ? (
                <div className="mt-1 text-sm">
                  Your crew:{" "}
                  {j.crew
                    .map((c) => (c.vehicles?.length ? `${c.first_name} (${c.vehicles.join(", ")})` : c.first_name))
                    .join(", ")}
                </div>
              ) : null}
              {j.job_date ? (
                <div className="muted mt-1 text-sm">
                  {dateLongDisplayNoYear(j.job_date)}
                  {j.arrival_time ? ` · ${timeDisplay(j.arrival_time)}` : ""}
                </div>
              ) : null}
              {j.quote_type ? <Quote j={j} agreementBody={agreement?.body ?? null} /> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
