import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, dateDisplay, instantTimeDisplay, money, phoneDisplay, phoneLinkTarget, timeDisplay } from "@/lib/format";
import {
  getCustomerBill,
  getCustomerLines,
  getJobRatings,
  getTicketCrew,
  getTicketPoc,
  type CustomerBill,
  type CustomerLine,
  type TicketCrew,
} from "@/lib/customer-ticket";
import { getJobHistory } from "@/lib/job-history";
import { acceptQuote, getPayLink } from "../actions";
import AcceptQuoteButton from "../AcceptQuoteButton";
import QuoteHelp from "./QuoteHelp";
import RateCrew from "./RateCrew";
import JobPhotoGallery from "@/components/JobPhotoGallery";
import JobHistoryPublic from "@/components/JobHistoryPublic";
import ReportDamage from "@/components/account/ReportDamage";
import Card from "@/ui/Card";
import Badge from "@/ui/Badge";
import StatusTrack from "@/ui/StatusTrack";
import { statusTone, CUSTOMER_TRACK, trackIndex } from "@/ui/display";
import AutoRefresh from "@/ui/AutoRefresh";

type Window = { date: string; start: string | null; end: string | null };
type Job = {
  job_id: string;
  job_number: string;
  title: string | null;
  service: string | null;
  status: string;
  status_label: string;
  job_date: string | null;
  arrival_time: string | null;
  arrival_end_time: string | null;
  arrival_windows: Window[] | null;
  stop_addresses: string[] | null;
  description: string | null;
  site_parking: string | null;
  site_access: string | null;
  quote_type: "fixed" | "estimate" | null;
  quote_est_hours: number | null;
  quote_crew_pay: number | null;
  quote_other_costs: number | null;
  quote_total: number | null;
  agreement_signed: boolean;
};

const COLUMNS =
  "job_id, job_number, title, service, status, status_label, job_date, arrival_time, arrival_end_time, arrival_windows, " +
  "stop_addresses, description, site_parking, site_access, quote_type, quote_est_hours, quote_crew_pay, quote_other_costs, " +
  "quote_total, agreement_signed";

const PRE_QUOTE = ["Inquiry", "Assigning", "Queued", "Pending review", "Being reviewed"];
const LINING_UP = ["Quote accepted", "Assigned", "Pending deposit"];
const ENDED = ["Cancelled", "Lost", "Rejected"];

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 py-[9px] text-[15px] ${strong ? "font-semibold" : ""} text-[var(--c-text)]`}>
      <span className={strong ? "" : "text-[var(--c-muted)]"}>{label}</span>
      <span className="mono font-medium">{value}</span>
    </div>
  );
}

/** Per seat: the item (hours x rate, or just the flat price), travel and extras. */
function ItemLines({ lines }: { lines: CustomerLine[] }) {
  return lines.map((l, i) => (
    <div key={i} className="py-[9px] text-[15px] text-[var(--c-text)]">
      <div className="flex justify-between gap-3">
        <span className="min-w-0">{l.label}</span>
        <span className="mono shrink-0 font-medium">{money(l.amount)}</span>
      </div>
      {l.hours ? (
        <p className="text-[13px] text-[var(--c-muted)]">
          {Number(l.hours)} hrs x {money(Number(l.rate ?? 0))}
        </p>
      ) : null}
    </div>
  ));
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h2 className="font-heading text-[20px] font-bold leading-[1.18] tracking-[-0.3px] text-[var(--c-text)]">{children}</h2>;
}

function Stops({ stops }: { stops: string[] | null }) {
  if (!stops?.length) return null;
  return (
    <ol className="flex flex-col gap-1 text-[15px] text-[var(--c-text)]">
      {stops.map((a, i) => (
        <li key={i} className="flex gap-2">
          <span className="mono text-[var(--c-muted)]">{i + 1}.</span>
          <span className="min-w-0">{a}</span>
        </li>
      ))}
    </ol>
  );
}

function CrewList({ crew }: { crew: TicketCrew[] }) {
  if (!crew.length) return null;
  return (
    <ul className="flex flex-col gap-3">
      {crew.map((c) => (
        <li key={c.job_worker_id} className="flex items-center gap-3">
          {c.photo_url ? (
            // A signed, short-lived URL from private storage; next/image would need the host configured.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.photo_url} alt="" className="size-11 shrink-0 rounded-full object-cover" />
          ) : (
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--c-raised)] text-[15px] font-semibold text-[var(--c-text)]">
              {c.first_name.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="min-w-0">
            <p className="text-[16px] font-semibold text-[var(--c-text)]">{c.first_name}</p>
            {c.vehicles?.length ? <p className="text-[14px] text-[var(--c-muted)]">{c.vehicles.join(", ")}</p> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

type Deposit = { status: string; amount_invoiced: number | null; pay_url: string | null };

/** Shown whenever money is due but the link is not made yet: makes it, then opens it. */
function GetLink({ jobId, kind }: { jobId: string; kind: "deposit" | "balance" }) {
  return (
    <form action={getPayLink}>
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="kind" value={kind} />
      <button type="submit" className="btn btn-primary ui-btn-lg w-full text-[17px]">
        Get my payment link
      </button>
    </form>
  );
}

function DepositPay({ d, jobId }: { d: Deposit | null; jobId: string }) {
  if (d?.status === "paid") return <p className="text-[15px] font-semibold text-[var(--c-text)]">Deposit paid</p>;
  const url = d?.pay_url && /^https:\/\//i.test(d.pay_url) ? d.pay_url : null;
  if (!url) return <GetLink jobId={jobId} kind="deposit" />;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-primary ui-btn-lg w-full text-[17px]">
      Pay deposit {money(d?.amount_invoiced ?? 0)}
    </a>
  );
}

type Balance = { status: string; amount_invoiced: number | null; pay_url: string | null; link_updated_at: string | null };

/** The running balance while the crew works, so it can be compared with the quote. No pay button until the crew finishes. */
function BalancePay({ b, due }: { b: Balance | null; due: number | null }) {
  if (b?.status === "paid") return <p className="text-[15px] font-semibold text-[var(--c-text)]">Balance paid</p>;
  const amount = b?.amount_invoiced ?? due;
  return (
    <div className="flex flex-col gap-2">
      {amount !== null && (
        <Line
          label={`Balance so far${b?.link_updated_at ? ` · updated ${instantTimeDisplay(b.link_updated_at)}` : ""}`}
          value={money(amount)}
          strong
        />
      )}
      <p className="text-[15px] text-[var(--c-muted)]">The payment link appears when the crew finishes.</p>
    </div>
  );
}

function ArrivalText({ j }: { j: Job }) {
  if (!j.job_date) return <p className="text-[15px] text-[var(--c-muted)]">We&apos;ll confirm your arrival time soon.</p>;
  const range =
    j.arrival_time && j.arrival_end_time
      ? `${timeDisplay(j.arrival_time)} to ${timeDisplay(j.arrival_end_time)}`
      : j.arrival_time
        ? timeDisplay(j.arrival_time)
        : null;
  return (
    <p className="text-[17px] font-semibold text-[var(--c-text)]">
      {dateLongDisplayNoYear(j.job_date)}
      {range ? ` · ${range}` : ""}
    </p>
  );
}

function BillCard({ bill, hourly, lines, jobId, balanceUrl }: { bill: CustomerBill; hourly: boolean; lines: CustomerLine[] | null; jobId: string; balanceUrl: string | null }) {
  const paid = bill.payment_status === "paid" || (bill.total > 0 && bill.balance <= 0);
  const safeLink = [bill.payment_link, balanceUrl].find((u) => u && /^https:\/\//i.test(u)) ?? null;
  const safeReceipt = bill.receipt_url && /^https:\/\//i.test(bill.receipt_url) ? bill.receipt_url : null;
  return (
    <div className="flex flex-col">
      {lines ? (
        <ItemLines lines={lines} />
      ) : (
        <Line
          label={hourly && bill.crew_hours > 0 ? `Your crew (${bill.crew_hours} hours)` : "Your crew"}
          value={money(bill.crew)}
        />
      )}
      {bill.other_costs !== 0 && <Line label="Other costs" value={money(bill.other_costs)} />}
      <Line label={lines ? "Service fee" : "Fees"} value={money(bill.fees)} />
      <div className="border-t border-[var(--c-border)]">
        <Line label="Total" value={money(bill.total)} strong />
      </div>
      {bill.paid > 0 && <Line label="Paid so far" value={`− ${money(bill.paid)}`} />}
      <div className="border-t border-[var(--c-border)]">
        <Line label={paid ? "Balance" : "Balance due"} value={money(bill.balance)} strong />
      </div>
      {bill.due_on && !paid && <p className="text-[13px] text-[var(--c-muted)]">Due {dateDisplay(bill.due_on)}</p>}
      <div className="mt-3 flex flex-col gap-2">
        {paid ? (
          <>
            <p className="text-[15px] font-semibold text-[var(--c-text)]">Paid. Thank you.</p>
            {safeReceipt && (
              <a href={safeReceipt} target="_blank" rel="noopener noreferrer" className="btn ui-btn-md w-full">
                View receipt
              </a>
            )}
          </>
        ) : safeLink ? (
          <a href={safeLink} target="_blank" rel="noopener noreferrer" className="btn btn-primary ui-btn-lg w-full text-[17px]">
            Pay {money(bill.balance)}
          </a>
        ) : (
          <GetLink jobId={jobId} kind="balance" />
        )}
      </div>
    </div>
  );
}

export default async function CustomerJobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error: pageError } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const supabase = await createClient();
  const { data, error } = await supabase.from("v_customer_jobs").select(COLUMNS).eq("job_id", id).maybeSingle();

  const back = (
    <Link href="/c/jobs" className="flex min-h-11 items-center text-[15px] font-semibold text-[var(--c-muted)]">
      ‹ My jobs
    </Link>
  );

  if (error) {
    return (
      <div className="flex flex-col gap-3">
        {back}
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load this job: {error.message}
        </p>
      </div>
    );
  }
  if (!data) notFound();
  const j = data as unknown as Job;
  const s = j.status;

  const showCrew = ["time_changed", "Booked", "On the way", "Working", "Pending balance", "Completed"].includes(s);
  const showBill = s === "Pending balance" || s === "Completed";

  const [crewRes, pocRes, billRes, ratingsRes, historyRes, agreementRes, waitingRes, lines, depositRes, balanceRes, dueRes] = await Promise.all([
    showCrew ? getTicketCrew(id) : Promise.resolve({ crew: [] as TicketCrew[], error: null }),
    ["Booked", "On the way", "Working", "Pending balance", "time_changed"].includes(s) ? getTicketPoc(id) : Promise.resolve(null),
    showBill ? getCustomerBill(id) : Promise.resolve({ bill: null, error: null }),
    s === "Completed" ? getJobRatings(id) : Promise.resolve({ rows: [], error: null }),
    getJobHistory(id),
    s === "Quoted"
      ? supabase
          .from("agreement_texts")
          .select("body")
          .eq("kind", "customer")
          .lte("effective_from", new Date().toISOString().slice(0, 10))
          .order("effective_from", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    s === "Quoted"
      ? supabase.from("paperwork_requests").select("id", { count: "exact", head: true }).eq("status", "pending").ilike("title", "%agreement%")
      : Promise.resolve({ count: 0, error: null }),
    s === "Quoted" || showBill ? getCustomerLines(id) : Promise.resolve(null),
    ["Quote accepted", "Assigned", "Pending deposit", "Booked"].includes(s)
      ? supabase.rpc("my_job_deposit", { p_job: id })
      : Promise.resolve({ data: [], error: null }),
    s === "Working" || s === "Pending balance" ? supabase.rpc("my_job_balance", { p_job: id }) : Promise.resolve({ data: [], error: null }),
    s === "Working" ? supabase.rpc("my_job_balance_due", { p_job: id }) : Promise.resolve({ data: null, error: null }),
  ]);
  const balance = ((balanceRes.data ?? []) as Balance[])[0] ?? null;
  const due = dueRes.data as number | null;
  const deposit = ((depositRes.data ?? []) as Deposit[])[0] ?? null;

  const agreementBody = (agreementRes.data as { body: string } | null)?.body ?? null;
  const agreementWaiting = ((waitingRes as { count: number | null }).count ?? 0) > 0;
  const step = trackIndex(s);
  const hourly = j.quote_type === "estimate";
  const fees = (j.quote_total ?? 0) - (j.quote_crew_pay ?? 0) - (j.quote_other_costs ?? 0);
  const poc = pocRes;
  const loadErrors = [crewRes.error, billRes.error, ratingsRes.error, depositRes.error?.message, balanceRes.error?.message, dueRes.error?.message].filter(Boolean) as string[];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <AutoRefresh seconds={15} />
      {back}
      <div className="flex items-start gap-2">
        <h1 className="font-heading min-w-0 flex-1 text-[28px] font-extrabold leading-[1.18] tracking-[-0.4px] text-[var(--c-text)]">
          {j.title || j.service || j.job_number}
        </h1>
        <Badge tone={statusTone(s)}>{j.status_label}</Badge>
      </div>
      {pageError ? (
        <p role="alert" className="ui-card text-sm text-[var(--c-danger)]">{pageError}</p>
      ) : null}
      {loadErrors.map((m) => (
        <p key={m} role="alert" className="ui-card text-sm text-[var(--c-danger)]">Could not load part of this page: {m}</p>
      ))}

      {/* The now step: one card per status. */}
      <Card className="flex flex-col gap-3">
        {PRE_QUOTE.includes(s) && (
          <>
            <Heading>We&apos;re putting your quote together</Heading>
            <p className="text-[15px] text-[var(--c-muted)]">Your dispatcher is looking at your request. We&apos;ll let you know as soon as your quote is ready.</p>
          </>
        )}

        {s === "Quoted" && (
          <>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <Heading>{j.quote_type === "fixed" ? "Your quote" : "Your estimate"}</Heading>
              </div>
              <QuoteHelp jobId={id} />
            </div>
            <div className="flex flex-col">
              {lines ? (
                <>
                  <ItemLines lines={lines} />
                  {(j.quote_other_costs ?? 0) !== 0 && <Line label="Other costs" value={money(j.quote_other_costs ?? 0)} />}
                  <Line label="Service fee" value={money(fees)} />
                </>
              ) : (
                <>
                  <Line label="Your crew" value={money(j.quote_crew_pay ?? 0)} />
                  {(j.quote_other_costs ?? 0) !== 0 && <Line label="Other costs" value={money(j.quote_other_costs ?? 0)} />}
                  <Line label="Fees" value={money(fees)} />
                </>
              )}
              <div className="border-t border-[var(--c-border)]">
                <Line label={j.quote_type === "fixed" ? "Total" : "Estimated total"} value={money(j.quote_total ?? 0)} strong />
              </div>
              {hourly && j.quote_est_hours ? (
                <p className="text-[13px] text-[var(--c-muted)]">
                  Based on about {j.quote_est_hours} hours. You pay for the real time on the job.
                </p>
              ) : null}
            </div>
            <form action={acceptQuote} className="flex flex-col gap-3">
              <input type="hidden" name="job_id" value={id} />
              <input type="hidden" name="return_to" value={`/c/jobs/${id}`} />
              {!j.agreement_signed && agreementBody && (
                <>
                  <details className="text-[13px] text-[var(--c-muted)]">
                    <summary className="link cursor-pointer">Customer agreement</summary>
                    <p className="mt-1 whitespace-pre-wrap">{agreementBody}</p>
                  </details>
                  <div className="field !mb-0">
                    <label className="label" htmlFor="sign_name">Full name (signs the customer agreement)</label>
                    <input id="sign_name" name="signed_name" required className="input h-[52px]" autoComplete="name" />
                  </div>
                </>
              )}
              <AcceptQuoteButton blocked={agreementWaiting && !j.agreement_signed} />
            </form>
          </>
        )}

        {LINING_UP.includes(s) && (
          <>
            <Heading>{s === "Pending deposit" ? "One more step before we book you" : "Your quote is accepted"}</Heading>
            <p className="text-[15px] text-[var(--c-muted)]">
              {s === "Pending deposit"
                ? "Pay your deposit to book your job."
                : "We're lining up your crew. You'll hear from us as soon as it's booked."}
            </p>
            {s !== "Assigned" && <DepositPay d={deposit} jobId={id} />}
            <ArrivalText j={j} />
          </>
        )}

        {s === "time_changed" && (
          <>
            <Heading>Confirming the new time</Heading>
            <p className="text-[15px] text-[var(--c-muted)]">Your time changed. We&apos;re checking it with your crew and will let you know.</p>
            <ArrivalText j={j} />
          </>
        )}

        {["Booked", "On the way", "Working"].includes(s) && (
          <>
            <Heading>{s === "Booked" ? "You're booked" : s === "On the way" ? "Your crew is on the way" : "Your crew is working"}</Heading>
            {s === "Booked" && <DepositPay d={deposit} jobId={id} />}
            {s === "Working" && <BalancePay b={balance} due={due} />}
            <ArrivalText j={j} />
            {step >= 0 && (
              <div className="flex flex-col gap-2">
                <StatusTrack steps={[...CUSTOMER_TRACK]} current={s} />
                <p className="text-[13px] font-semibold text-[var(--c-muted)]">
                  Step {step + 1} of {CUSTOMER_TRACK.length} · {CUSTOMER_TRACK[step].label}
                </p>
              </div>
            )}
          </>
        )}

        {s === "Pending balance" && (
          <>
            <Heading>Your final bill</Heading>
            <p className="text-[15px] text-[var(--c-muted)]">The work is done. Here is what you owe.</p>
            {billRes.bill && <BillCard bill={billRes.bill} hourly={hourly} lines={lines} jobId={id} balanceUrl={balance?.status === "paid" ? null : (balance?.pay_url ?? null)} />}
          </>
        )}

        {s === "Completed" && (
          <>
            <Heading>{ratingsRes.rows.length ? "Thanks for rating your crew" : "How did your crew do?"}</Heading>
            {ratingsRes.rows.length === 0 && crewRes.crew.length > 0 && (
              <RateCrew jobId={id} crew={crewRes.crew.map((c) => ({ job_worker_id: c.job_worker_id, first_name: c.first_name }))} />
            )}
            {ratingsRes.rows.length > 0 && (
              <ul className="flex flex-col gap-1 text-[15px] text-[var(--c-text)]">
                {ratingsRes.rows.map((r) => (
                  <li key={r.job_worker_id} className="flex justify-between gap-3">
                    <span>{r.worker_name}</span>
                    <span aria-label={`${r.stars} out of 5 stars`}>{"★".repeat(r.stars)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {ENDED.includes(s) && (
          <>
            <Heading>This job ended</Heading>
            <p className="text-[15px] text-[var(--c-muted)]">Questions? Contact support below, or book again.</p>
          </>
        )}

        {(s === "Completed" || ENDED.includes(s)) && (
          <Link href={`/c?again=${id}`} className="btn ui-btn-md w-full">
            Book again
          </Link>
        )}
      </Card>

      {showCrew && crewRes.crew.length > 0 && (
        <Card className="flex flex-col gap-3">
          <Heading>Your crew</Heading>
          <CrewList crew={crewRes.crew} />
          {poc && (
            <p className="text-[15px] text-[var(--c-text)]">
              Point of contact: <span className="font-semibold">{poc.first_name}</span>
              {poc.phone ? (
                <>
                  {" "}
                  <a className="link mono" href={`tel:${phoneLinkTarget(poc.phone)}`}>{phoneDisplay(poc.phone)}</a>
                </>
              ) : null}
            </p>
          )}
        </Card>
      )}

      {showBill && s === "Completed" && billRes.bill && (
        <Card className="flex flex-col gap-3">
          <Heading>Your bill</Heading>
          <BillCard bill={billRes.bill} hourly={hourly} lines={lines} jobId={id} balanceUrl={null} />
        </Card>
      )}

      <Card className="flex flex-col gap-3">
        <Heading>Job details</Heading>
        <p className="text-[13px] text-[var(--c-muted)]">{j.job_number}</p>
        {s !== "Booked" && s !== "On the way" && s !== "Working" && j.job_date && <ArrivalText j={j} />}
        {(j.arrival_windows?.length ?? 0) > 1 && (
          <ul className="flex flex-col gap-1 text-[14px] text-[var(--c-muted)]">
            {j.arrival_windows!.map((w, i) => (
              <li key={i}>
                {dateLongDisplayNoYear(w.date)}
                {w.start ? ` · ${timeDisplay(w.start)}${w.end ? ` to ${timeDisplay(w.end)}` : ""}` : ""}
              </li>
            ))}
          </ul>
        )}
        <Stops stops={j.stop_addresses} />
        {j.description && <p className="whitespace-pre-wrap text-[15px] text-[var(--c-text)]">{j.description}</p>}
        {j.site_parking && <p className="text-[14px] text-[var(--c-muted)]">Parking: {j.site_parking}</p>}
        {j.site_access && <p className="text-[14px] text-[var(--c-muted)]">Access: {j.site_access}</p>}
      </Card>

      <Card className="flex flex-col gap-3">
        <Heading>Photos</Heading>
        <JobPhotoGallery jobId={id} />
      </Card>

      <Card className="flex flex-col gap-3">
        <Heading>History</Heading>
        {historyRes.error ? (
          <p role="alert" className="text-sm text-[var(--c-danger)]">Could not load the history: {historyRes.error}</p>
        ) : (
          <JobHistoryPublic rows={historyRes.rows} />
        )}
      </Card>

      <div className="flex flex-col gap-2">
        {/* Damage can only happen once the crew has started. */}
        {["On the way", "Working", "Pending balance", "Completed"].includes(j.status) && <ReportDamage jobId={id} />}
        <Link href={`/support/new?job=${encodeURIComponent(id)}`} className="btn ui-btn-md w-full">
          Contact support
        </Link>
      </div>
    </div>
  );
}
