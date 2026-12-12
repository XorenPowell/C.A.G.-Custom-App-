import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, money, timeDisplay } from "@/lib/format";
import { acceptQuote, getPayLink, saveFirstName } from "./actions";
import AcceptQuoteButton from "./AcceptQuoteButton";
import Card from "@/ui/Card";
import Badge from "@/ui/Badge";
import Button from "@/ui/Button";
import StatusTrack from "@/ui/StatusTrack";
import { statusTone, CUSTOMER_TRACK, trackIndex } from "@/ui/display";
import AutoRefresh from "@/ui/AutoRefresh";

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
  /** The seats by role, e.g. Driver x1, Helper x2 (migration 078). */
  quote_seat_lines: { role: string; count: number }[] | null;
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

type PayLink = { job_id: string; payment_kind: string; status: string; amount_invoiced: number | null; pay_url: string };

/** Which payment link is due at each status. */
const DUE_KIND: Record<string, string> = {
  "Quote accepted": "deposit",
  "Pending deposit": "deposit",
  Booked: "deposit",
  Working: "balance",
  "Pending balance": "balance",
};

const QUOTE_COLUMNS =
  "quote_type, quote_fixed_total, quote_hourly_rate, quote_min_hours, quote_est_hours, quote_seats, quote_seat_lines, " +
  "quote_crew_pay, quote_other_costs, quote_commission_percent, quote_commission, " +
  "quote_pos_fee_percent, quote_pos_fee, quote_cag_fee, quote_total, quote_accepted_at, agreement_signed";

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 py-[9px] text-[15px] ${strong ? "font-semibold text-[var(--c-text)]" : "text-[var(--c-text)]"}`}>
      <span className={strong ? "" : "text-[var(--c-muted)]"}>{label}</span>
      <span className="mono font-medium">{value}</span>
    </div>
  );
}

/** The quote as pay plus fees, the same figures the dispatcher's ticket uses. */
function Quote({
  j,
  agreementBody,
  agreementWaiting,
}: {
  j: CustomerJob;
  agreementBody: string | null;
  /** An agreement is waiting in their Tasks (paperwork) and the customer agreement is not signed. */
  agreementWaiting: boolean;
}) {
  const crew = (j.quote_seat_lines ?? []).map((l) => `${l.role} ×${l.count}`).join(", ");

  return (
    <div className="flex flex-col border-t border-[var(--c-border)] pt-3">
      <div className="text-[12px] font-semibold uppercase tracking-[0.72px] text-[var(--c-muted)]">
        {j.quote_type === "fixed" ? "Quote" : "Estimate"}
      </div>
      <div className="mb-1 text-[13px] text-[var(--c-muted)]">
        Crew: {crew || `${j.quote_seats ?? 1} seat(s)`}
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
        <form action={acceptQuote} className="mt-3 flex flex-col gap-3">
          <input type="hidden" name="job_id" value={j.job_id} />
          {!j.agreement_signed && agreementBody && (
            <>
              <details className="text-[13px] text-[var(--c-muted)]">
                <summary className="link cursor-pointer">Customer agreement</summary>
                <p className="mt-1 whitespace-pre-wrap">{agreementBody}</p>
              </details>
              <div className="field !mb-0">
                <label className="label" htmlFor={`sign_${j.job_id}`}>
                  Full name (signs the customer agreement)
                </label>
                <input id={`sign_${j.job_id}`} name="signed_name" required className="input h-[52px]" autoComplete="name" />
              </div>
            </>
          )}
          <AcceptQuoteButton blocked={agreementWaiting && !j.agreement_signed} />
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

  // An agreement already sent to this customer as paperwork and not yet signed.
  const { count: waitingCount } = await supabase
    .from("paperwork_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending")
    .ilike("title", "%agreement%");
  const agreementWaiting = (waitingCount ?? 0) > 0;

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
  const { data: linkData } = await supabase.rpc("my_pay_links");
  const links = (linkData ?? []) as PayLink[];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <AutoRefresh seconds={15} />
      <h1 className="font-heading text-[34px] font-extrabold leading-[1.18] tracking-[-0.51px] text-[var(--c-text)]">
        My jobs
      </h1>
      {pageError ? (
        <p role="alert" className="ui-card text-sm text-[var(--c-danger)]">{pageError}</p>
      ) : null}
      {needsName === true ? (
        <Card className="flex flex-col gap-3">
          <p className="text-[15px] text-[var(--c-text)]">Your job needs your first name before we can send it on.</p>
          <form action={saveFirstName} className="flex flex-col gap-3">
            <div className="field !mb-0">
              <label className="label" htmlFor="first_name">First name</label>
              <input id="first_name" name="first_name" required className="input h-[52px]" autoComplete="given-name" />
            </div>
            <Button type="submit" variant="primary" size="lg" className="w-full text-[17px]">
              Save name
            </Button>
          </form>
        </Card>
      ) : null}
      {jobs.length === 0 ? (
        <p className="text-[15px] text-[var(--c-muted)]">No jobs yet.</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {jobs.map((j) => {
            const step = trackIndex(j.status);
            return (
              <li key={j.job_id}>
                <Card className="flex flex-col gap-3">
                  <div className="flex items-start gap-2">
                    <Link
                      href={`/c/jobs/${j.job_id}`}
                      className="font-heading flex min-h-11 min-w-0 flex-1 items-center text-[20px] font-bold leading-[1.18] tracking-[-0.3px] text-[var(--c-text)]"
                    >
                      {j.title || j.service || j.job_number}
                      <span aria-hidden className="ml-1 text-[var(--c-muted)]">›</span>
                    </Link>
                    <Badge tone={statusTone(j.status)}>{j.status_label}</Badge>
                  </div>
                  {j.job_date ? (
                    <p className="text-[15px] text-[var(--c-muted)]">
                      {dateLongDisplayNoYear(j.job_date)}
                      {j.arrival_time ? ` · ${timeDisplay(j.arrival_time)}` : ""}
                    </p>
                  ) : null}
                  {(() => {
                    const k = DUE_KIND[j.status];
                    const rows = links.filter((l) => l.job_id === j.job_id && l.status !== "paid" && /^https:\/\//i.test(l.pay_url));
                    const p = k ? (rows.find((l) => l.payment_kind === k) ?? (k === "balance" ? rows.find((l) => l.payment_kind === "bill") : undefined)) : undefined;
                    if (p) {
                      return (
                        <a href={p.pay_url} target="_blank" rel="noopener noreferrer" className="btn btn-primary self-start">
                          Pay {money(p.amount_invoiced ?? 0)}
                        </a>
                      );
                    }
                    const paid = k && links.some((l) => l.job_id === j.job_id && l.status === "paid" && (l.payment_kind === k || (k === "balance" && l.payment_kind === "bill")));
                    return k && !paid ? (
                      <form action={getPayLink}>
                        <input type="hidden" name="job_id" value={j.job_id} />
                        <input type="hidden" name="kind" value={k} />
                        <button type="submit" className="btn btn-primary self-start">Get my payment link</button>
                      </form>
                    ) : null;
                  })()}
                  {step >= 0 && (
                    <div className="flex flex-col gap-2">
                      <StatusTrack steps={[...CUSTOMER_TRACK]} current={j.status} />
                      <p className="text-[13px] font-semibold text-[var(--c-muted)]">
                        Step {step + 1} of {CUSTOMER_TRACK.length} · {CUSTOMER_TRACK[step].label}
                      </p>
                    </div>
                  )}
                  {j.crew?.length ? (
                    <div className="flex items-center gap-2.5">
                      <div className="flex shrink-0 -space-x-1">
                        {j.crew.map((c, i) => (
                          <span
                            key={i}
                            className="flex size-9 items-center justify-center rounded-full bg-[var(--c-raised)] text-[13px] font-semibold text-[var(--c-text)]"
                          >
                            {c.first_name.charAt(0).toUpperCase()}
                          </span>
                        ))}
                      </div>
                      <p className="min-w-0 text-[14px] text-[var(--c-text)]">
                        Your crew:{" "}
                        {j.crew
                          .map((c) => (c.vehicles?.length ? `${c.first_name} (${c.vehicles.join(", ")})` : c.first_name))
                          .join(", ")}
                      </p>
                    </div>
                  ) : null}
                  {j.quote_type ? <Quote j={j} agreementBody={agreement?.body ?? null} agreementWaiting={agreementWaiting} /> : null}
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
