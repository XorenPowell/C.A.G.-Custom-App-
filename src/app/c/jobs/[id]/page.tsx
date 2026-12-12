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
  type TicketPoc,
} from "@/lib/customer-ticket";
import { getJobHistory } from "@/lib/job-history";
import { acceptQuote, getPayLink } from "../actions";
import AcceptQuoteButton from "../AcceptQuoteButton";
import QuoteHelp from "./QuoteHelp";
import RateCrew from "./RateCrew";
import JobPhotoGallery from "@/components/JobPhotoGallery";
import JobHistoryPublic from "@/components/JobHistoryPublic";
import ReportDamage from "@/components/account/ReportDamage";
import CustomerCard from "@/components/customer/CustomerCard";
import BackLink from "@/components/customer/BackLink";
import Icon from "@/components/customer/Icon";
import AgreementSheet from "@/components/customer/AgreementSheet";
import Sheet from "@/components/customer/Sheet";
import { splitAgreement } from "@/lib/agreement-clauses";
import StageTabs, { type Stage } from "@/components/customer/StageTabs";
import { StarMark } from "@/components/Star";
import { ENDED_STATUSES, PRE_QUOTE_STATUSES, customerStages } from "@/ui/display";
import AutoRefresh from "@/ui/AutoRefresh";
import BottomSheet from "@/ui/BottomSheet";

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

const LINING_UP = ["Quote accepted", "Assigned", "Pending deposit"];
const PRIMARY = "btn btn-primary ui-btn-lg w-full text-[17px]";

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 py-[9px] text-[15px] ${strong ? "font-semibold" : ""}`}>
      <span className={strong ? "" : "text-[var(--c-muted)]"}>{label}</span>
      <span className="mono font-medium">{value}</span>
    </div>
  );
}

/** Per seat: the item (hours x rate, or just the flat price), travel and extras. */
function ItemLines({ lines }: { lines: CustomerLine[] }) {
  return lines.map((l, i) => (
    <div key={i} className="py-[9px] text-[15px]">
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
  return <h2 className="font-heading text-[24px] font-extrabold leading-[1.2] tracking-[-0.3px]">{children}</h2>;
}

function Big({ children }: { children: React.ReactNode }) {
  return <p className="font-heading text-[44px] font-extrabold leading-none tracking-[-1px]">{children}</p>;
}

function Soft({ children }: { children: React.ReactNode }) {
  return <p className="text-[15px] text-[var(--c-muted)]">{children}</p>;
}

/** A card that folds its body away under a title and a one-line summary. */
function Fold({ title, summary, open, children }: { title: string; summary?: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-[16px] font-bold">{title}</span>
          {summary && <span className="block text-[14px] text-[var(--c-muted)]">{summary}</span>}
        </span>
        <span className="transition-transform group-open:rotate-180">
          <Icon name="down" />
        </span>
      </summary>
      <div className="flex flex-col border-t border-[var(--c-border)] pt-2">{children}</div>
    </details>
  );
}

function Stops({ stops }: { stops: string[] | null }) {
  if (!stops?.length) return null;
  return (
    <ol className="flex flex-col gap-1 text-[15px]">
      {stops.map((a, i) => (
        <li key={i} className="flex gap-2">
          <span className="mono text-[var(--c-muted)]">{i + 1}.</span>
          <span className="min-w-0">{a}</span>
        </li>
      ))}
    </ol>
  );
}

function Avatar({ crew }: { crew: Pick<TicketCrew, "first_name" | "photo_url"> }) {
  return crew.photo_url ? (
    // A signed, short-lived URL from private storage; next/image would need the host configured.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={crew.photo_url} alt="" className="size-11 shrink-0 rounded-full object-cover" />
  ) : (
    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--c-pill-on)] text-[16px] font-bold text-white">
      {crew.first_name.charAt(0).toUpperCase()}
    </span>
  );
}

function Vehicles({ crew }: { crew: TicketCrew[] }) {
  const vehicles = [...new Set(crew.flatMap((c) => c.vehicles ?? []))];
  if (!vehicles.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {vehicles.map((v) => (
        <span key={v} className="cust-chip">
          <Icon name="truck" size={16} />
          {v}
        </span>
      ))}
    </div>
  );
}

function CrewCard({ crew, poc }: { crew: TicketCrew[]; poc: TicketPoc | null }) {
  if (!crew.length) return null;
  return (
    <CustomerCard>
      <p className="cust-eyebrow">Your crew</p>
      <ul className="flex flex-col gap-3">
        {crew.map((c) => (
          <li key={c.job_worker_id} className="flex items-center gap-3">
            <Avatar crew={c} />
            <p className="min-w-0 text-[16px] font-bold">{c.first_name}</p>
          </li>
        ))}
      </ul>
      <Vehicles crew={crew} />
      {poc && (
        <p className="text-[15px]">
          Point of contact: <span className="font-semibold">{poc.first_name}</span>
          {poc.phone ? (
            <>
              {" "}
              <a className="link mono" href={`tel:${phoneLinkTarget(poc.phone)}`}>{phoneDisplay(poc.phone)}</a>
            </>
          ) : null}
        </p>
      )}
    </CustomerCard>
  );
}

function arrival(j: Job): { date: string; range: string | null } | null {
  if (!j.job_date) return null;
  const range =
    j.arrival_time && j.arrival_end_time
      ? `${timeDisplay(j.arrival_time)} to ${timeDisplay(j.arrival_end_time)}`
      : j.arrival_time
        ? timeDisplay(j.arrival_time)
        : null;
  return { date: dateLongDisplayNoYear(j.job_date), range };
}

/** "Sat, Dec 20 · 9:00 AM to 11:00 AM", or a promise to confirm it. */
function ArrivalText({ j }: { j: Job }) {
  const a = arrival(j);
  if (!a) return <Soft>We&apos;ll confirm your arrival time soon.</Soft>;
  return (
    <p className="text-[17px] font-semibold">
      {a.date}
      {a.range ? ` · ${a.range}` : ""}
    </p>
  );
}

/** Whole days from today (Chicago) to a yyyy-mm-dd date. */
function daysUntil(date: string): number {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** "Mike and Dre", "Mike, Dre and Jay". */
function names(list: string[]): string {
  return list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

/** "Saturday" within the week, else "Sat, Dec 20". */
function spokenDay(date: string): string {
  const d = daysUntil(date);
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  const [y, m, day] = date.split("-").map(Number);
  return d > 1 && d < 7 ? new Date(y, m - 1, day).toLocaleDateString("en-US", { weekday: "long" }) : dateLongDisplayNoYear(date);
}

type Deposit = { status: string; amount_invoiced: number | null; pay_url: string | null };
type Balance = { status: string; amount_invoiced: number | null; pay_url: string | null; link_updated_at: string | null };

/** Shown whenever money is due but the link is not made yet: makes it, then opens it. */
function GetLink({ jobId, kind }: { jobId: string; kind: "deposit" | "balance" }) {
  return (
    <form action={getPayLink}>
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="kind" value={kind} />
      <button type="submit" className={PRIMARY}>
        Get my payment link
      </button>
    </form>
  );
}

/** The deposit, in a sheet at thumb height: the amount shows even when it is dragged down. */
function DepositCard({ d, jobId, estimate }: { d: Deposit | null; jobId: string; estimate: number | null }) {
  if (d?.status === "paid") return null;
  const url = d?.pay_url && /^https:\/\//i.test(d.pay_url) ? d.pay_url : null;
  return (
    <BottomSheet label="Deposit" peek={76}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[17px] font-bold">Deposit</p>
          {d?.amount_invoiced != null && <p className="font-heading text-[28px] font-extrabold leading-none">{money(d.amount_invoiced)}</p>}
        </div>
        <p className="text-[14px] text-[var(--c-muted)]">
          {estimate != null ? `Holds your spot and counts toward your ${money(estimate)} estimate.` : "Holds your spot."}
        </p>
        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className={PRIMARY}>
            Pay {money(d?.amount_invoiced ?? 0)} with Square
          </a>
        ) : (
          <GetLink jobId={jobId} kind="deposit" />
        )}
        <p className="flex items-center gap-2 text-[13px] text-[var(--c-muted)]">
          <Icon name="lock" size={16} />
          Secure checkout by Square. The rest is due after the job.
        </p>
      </div>
    </BottomSheet>
  );
}

/** The running balance while the crew works, so it can be compared with the quote. No pay button until the crew finishes. */
function BalancePay({ b, due }: { b: Balance | null; due: number | null }) {
  if (b?.status === "paid") return <p className="text-[15px] font-semibold">Balance paid</p>;
  const amount = b?.amount_invoiced ?? due;
  return (
    <div className="flex flex-col gap-2 border-t border-[var(--c-border)] pt-3">
      {amount !== null && (
        <Line
          label={`Balance so far${b?.link_updated_at ? ` · updated ${instantTimeDisplay(b.link_updated_at)}` : ""}`}
          value={money(amount)}
          strong
        />
      )}
      <Soft>The payment link appears when the crew finishes.</Soft>
    </div>
  );
}

/** The itemised bill: crew, other costs, fees, total, paid so far and the balance. */
function BillLines({ bill, hourly, lines }: { bill: CustomerBill; hourly: boolean; lines: CustomerLine[] | null }) {
  const paid = bill.payment_status === "paid" || (bill.total > 0 && bill.balance <= 0);
  return (
    <div className="flex flex-col">
      {lines ? (
        <ItemLines lines={lines} />
      ) : (
        <Line label={hourly && bill.crew_hours > 0 ? `Your crew (${bill.crew_hours} hours)` : "Your crew"} value={money(bill.crew)} />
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
    </div>
  );
}

/** Pay the balance, or show that it is paid. */
function PayAction({ bill, jobId, balanceUrl }: { bill: CustomerBill; jobId: string; balanceUrl: string | null }) {
  const paid = bill.payment_status === "paid" || (bill.total > 0 && bill.balance <= 0);
  const safeLink = [bill.payment_link, balanceUrl].find((u) => u && /^https:\/\//i.test(u)) ?? null;
  if (paid) return <p className="text-[15px] font-semibold">Paid. Thank you.</p>;
  return safeLink ? (
    <a href={safeLink} target="_blank" rel="noopener noreferrer" className={PRIMARY}>
      Pay {money(bill.balance)} with Square
    </a>
  ) : (
    <GetLink jobId={jobId} kind="balance" />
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

  const back = <BackLink href="/c/jobs">My jobs</BackLink>;

  if (error) {
    return (
      <div className="flex flex-col gap-3">
        {back}
        <p role="alert" className="cust-card text-sm font-semibold text-[var(--c-danger)]">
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
  const stages = customerStages(s);
  const hourly = j.quote_type === "estimate";
  const fees = (j.quote_total ?? 0) - (j.quote_crew_pay ?? 0) - (j.quote_other_costs ?? 0);
  const poc = pocRes;
  const crew = crewRes.crew;
  const bill = billRes.bill;
  const ratings = ratingsRes.rows;
  const loadErrors = [crewRes.error, billRes.error, ratingsRes.error, depositRes.error?.message, balanceRes.error?.message, dueRes.error?.message].filter(Boolean) as string[];
  const when = arrival(j);
  const needsSignature = !j.agreement_signed && agreementBody;
  const route = [j.service, (j.stop_addresses?.length ?? 0) > 1 ? `${j.stop_addresses!.length} stops` : null].filter(Boolean).join(" · ");
  const safeReceipt = bill?.receipt_url && /^https:\/\//i.test(bill.receipt_url) ? bill.receipt_url : null;

  // ---- the big card at the top of the current stage ----
  const quoteBreakdown = (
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
    </div>
  );

  const heroes: Record<string, React.ReactNode> = {};
  for (const st of PRE_QUOTE_STATUSES) {
    heroes[st] = (
      <CustomerCard hero>
        <p className="cust-eyebrow">Your quote is in progress</p>
        <Heading>We&apos;re putting your quote together</Heading>
        <Soft>Your dispatcher is looking at your request. We&apos;ll let you know as soon as your quote is ready.</Soft>
      </CustomerCard>
    );
  }
  heroes.Quoted = (
    <>
      <CustomerCard hero>
        <p className="cust-eyebrow">{j.quote_type === "fixed" ? "Your quote" : "Your estimate"}</p>
        <Big>{money(j.quote_total ?? 0)}</Big>
        <Soft>
          {hourly && j.quote_est_hours
            ? `About ${j.quote_est_hours} hours. You only pay for the real time on the job.`
            : "A flat price for the whole job."}
        </Soft>
      </CustomerCard>
      <CustomerCard className="gap-0 py-2">
        <Fold title="See breakdown" summary="Crew, other costs, service fee">{quoteBreakdown}</Fold>
        <div className="border-t border-[var(--c-border)]">
          <QuoteHelp jobId={id} />
        </div>
      </CustomerCard>
      <form action={acceptQuote} className="flex flex-col gap-3">
        <input type="hidden" name="job_id" value={id} />
        <input type="hidden" name="return_to" value={`/c/jobs/${id}`} />
        {needsSignature ? (
          <AgreementSheet clauses={splitAgreement(agreementBody)} waiting={agreementWaiting} triggerClassName={PRIMARY} />
        ) : (
          <AcceptQuoteButton blocked={agreementWaiting && !j.agreement_signed} />
        )}
      </form>
    </>
  );
  for (const st of LINING_UP) {
    heroes[st] = (
      <>
        <CustomerCard hero>
          <p className="cust-eyebrow">{st === "Pending deposit" ? "One more step" : "Quote accepted"}</p>
          <Heading>{st === "Pending deposit" ? "One more step before we book you" : "We're lining up your crew"}</Heading>
          <Soft>{st === "Pending deposit" ? "Pay your deposit to book your job." : "You'll hear from us as soon as it's booked."}</Soft>
        </CustomerCard>
        {st !== "Assigned" && <DepositCard d={deposit} jobId={id} estimate={j.quote_total} />}
        <CustomerCard>
          <p className="cust-eyebrow">Planned arrival</p>
          <ArrivalText j={j} />
          <Soft>We&apos;ll lock the exact hour once your whole crew is in.</Soft>
        </CustomerCard>
      </>
    );
  }
  heroes.time_changed = (
    <CustomerCard hero tone="warn">
      <p className="cust-eyebrow !text-[var(--c-warn)]">Time change</p>
      <Heading>Your arrival time is changing</Heading>
      <ArrivalText j={j} />
      <Soft>We&apos;re confirming the new time with your crew. Nothing for you to do.</Soft>
    </CustomerCard>
  );
  const days = j.job_date ? daysUntil(j.job_date) : null;
  const spoken = j.job_date ? `${spokenDay(j.job_date)}${j.arrival_time ? ` at ${timeDisplay(j.arrival_time).replace(":00", "")}` : ""}` : null;
  const vehicles = [...new Set(crew.flatMap((c) => c.vehicles ?? []))];
  heroes.Booked = (
    <>
      <CustomerCard hero>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="cust-eyebrow">Your crew is set</p>
          {deposit?.status === "paid" && <span className="badge badge-good inline-flex h-6 items-center">Deposit paid</span>}
        </div>
        {spoken ? (
          <h2 className="font-heading text-[28px] font-extrabold leading-[1.15] tracking-[-0.4px]">
            {crew.length ? `${names(crew.map((c) => c.first_name))} ${crew.length > 1 ? "are" : "is"} coming` : "Your crew is coming"} {spoken}
          </h2>
        ) : (
          <Soft>We&apos;ll confirm your arrival time soon.</Soft>
        )}
        {crew.length > 0 && (
          <div className="flex items-center gap-3">
            <div className="flex shrink-0 -space-x-3 [&>*]:ring-2 [&>*]:ring-white">
              {crew.map((c) => (
                <Avatar key={c.job_worker_id} crew={c} />
              ))}
            </div>
            <p className="min-w-0 text-[14px] text-[var(--c-muted)]">{vehicles.length ? vehicles.join(" + ") : "Vetted local crew"}</p>
          </div>
        )}
        {days != null && days >= 0 && (
          <span className="cust-chip self-start">{days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days} days to go`}</span>
        )}
      </CustomerCard>
      {deposit?.status !== "paid" && <DepositCard d={deposit} jobId={id} estimate={j.quote_total} />}
    </>
  );
  const lead = crew[0];
  heroes["On the way"] = (
    <CustomerCard hero tone="live">
      <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--c-live)]">
        <span aria-hidden className="size-2.5 rounded-full bg-[var(--c-live)]" />
        Live
      </p>
      <div className="flex items-center gap-3">
        {lead && <Avatar crew={lead} />}
        <Heading>{lead ? `${lead.first_name} is on the way` : "Your crew is on the way"}</Heading>
      </div>
      {when?.range && (
        <p className="flex items-center gap-2 rounded-[12px] bg-[var(--c-pill-on)] px-3.5 py-3 text-[15px] font-semibold text-white">
          <Icon name="clock" />
          <span className="min-w-0">Arriving in your {when.range} window</span>
        </p>
      )}
      {poc?.phone && (
        <div className="grid grid-cols-2 gap-2.5">
          <a href={`tel:${phoneLinkTarget(poc.phone)}`} className="btn btn-primary ui-btn-md">
            <Icon name="phone" size={18} />
            Call {poc.first_name}
          </a>
          <a href={`sms:${phoneLinkTarget(poc.phone)}`} className="btn ui-btn-md">
            <Icon name="chat" size={18} />
            Text
          </a>
        </div>
      )}
    </CustomerCard>
  );
  heroes.Working = (
    <CustomerCard hero tone="live">
      <p className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--c-live)]">
        <span aria-hidden className="size-2.5 rounded-full bg-[var(--c-live)]" />
        Your crew is working
      </p>
      <BalancePay b={balance} due={due} />
    </CustomerCard>
  );
  heroes["Pending balance"] = (
    <>
      <CustomerCard hero>
        <p className="cust-eyebrow">All done!</p>
        <Heading>Here&apos;s your final bill</Heading>
        {bill && (
          <>
            <Big>{money(bill.balance)}</Big>
            <Soft>Balance due{bill.crew_hours > 0 ? ` · ${bill.crew_hours} hrs` : ""}</Soft>
            <PayAction bill={bill} jobId={id} balanceUrl={balance?.status === "paid" ? null : (balance?.pay_url ?? null)} />
          </>
        )}
      </CustomerCard>
      {bill && (
        <CustomerCard className="gap-0 py-2">
          <Fold title="See breakdown" summary={`Total ${money(bill.total)}${bill.paid > 0 ? ` · ${money(bill.paid)} already paid` : ""}`} open>
            <BillLines bill={bill} hourly={hourly} lines={lines} />
          </Fold>
        </CustomerCard>
      )}
    </>
  );
  heroes.Completed = (
    <>
      <CustomerCard hero>
        <Heading>{ratings.length ? "Thanks for rating your crew" : "How did your crew do?"}</Heading>
        {ratings.length === 0 && crew.length > 0 && (
          <RateCrew jobId={id} crew={crew.map((c) => ({ job_worker_id: c.job_worker_id, first_name: c.first_name }))} />
        )}
        {ratings.length > 0 && (
          <ul className="flex flex-col gap-2 text-[16px]">
            {ratings.map((r) => (
              <li key={r.job_worker_id} className="flex items-center justify-between gap-3">
                <span className="min-w-0 font-semibold">{r.worker_name}</span>
                <span className="flex shrink-0 text-[var(--c-gold)]" role="img" aria-label={`${r.stars} out of 5 stars`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <StarMark key={n} filled={n <= r.stars} size={22} />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CustomerCard>
      {bill && (
        <CustomerCard className="gap-0 py-2">
          <div className="flex min-h-12 items-center justify-between gap-3 pb-2">
            <div className="min-w-0">
              <p className="text-[16px] font-bold">Paid in full</p>
              <p className="text-[14px] text-[var(--c-muted)]">{money(bill.total)}</p>
            </div>
            {safeReceipt && (
              <a href={safeReceipt} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center text-[15px] font-semibold text-[var(--c-accent)]">
                Receipt
              </a>
            )}
          </div>
          <div className="border-t border-[var(--c-border)]">
            <Fold title="See breakdown">
              <BillLines bill={bill} hourly={hourly} lines={lines} />
            </Fold>
          </div>
        </CustomerCard>
      )}
    </>
  );

  // ---- supporting cards, by stage ----
  const requestCard = (
    <CustomerCard>
      <p className="cust-eyebrow">What you asked for</p>
      {j.description && <p className="whitespace-pre-wrap text-[16px]">&ldquo;{j.description}&rdquo;</p>}
      {(j.arrival_windows?.length ?? 0) > 0 ? (
        <ul className="flex flex-col gap-1 border-t border-[var(--c-border)] pt-3 text-[15px]">
          {j.arrival_windows!.map((w, i) => (
            <li key={i}>
              <span className="font-bold">{dateLongDisplayNoYear(w.date)}</span>
              {w.start ? <span className="text-[var(--c-muted)]">{` · ${timeDisplay(w.start)}${w.end ? ` to ${timeDisplay(w.end)}` : ""}`}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        when && (
          <p className="border-t border-[var(--c-border)] pt-3 text-[15px]">
            <span className="font-bold">{when.date}</span>
            {when.range ? <span className="text-[var(--c-muted)]">{` · ${when.range}`}</span> : null}
          </p>
        )
      )}
      {(j.stop_addresses?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-1 border-t border-[var(--c-border)] pt-3">
          <p className="text-[16px] font-bold">{j.stop_addresses!.length === 1 ? "1 stop" : `${j.stop_addresses!.length} stops`}</p>
          <Stops stops={j.stop_addresses} />
        </div>
      )}
    </CustomerCard>
  );
  const quoteCard =
    j.quote_total != null ? (
      <CustomerCard>
        <p className="cust-eyebrow">{j.quote_type === "fixed" ? "Your quote" : "Your estimate"}</p>
        <div className="flex items-end justify-between gap-3">
          <p className="min-w-0 text-[14px] text-[var(--c-muted)]">
            {hourly && j.quote_est_hours ? `About ${j.quote_est_hours} hrs · you pay for real time` : "Flat price"}
          </p>
          <p className="font-heading text-[28px] font-extrabold leading-none">{money(j.quote_total)}</p>
        </div>
      </CustomerCard>
    ) : null;
  const totalCard =
    j.quote_total != null ? (
      <CustomerCard className="gap-0 py-2">
        <div className="flex min-h-12 items-center justify-between gap-3 pb-2">
          <div className="min-w-0">
            <p className="text-[16px] font-bold">{j.quote_type === "fixed" ? "Total" : "Estimated total"}</p>
            <p className="text-[14px] text-[var(--c-muted)]">{hourly && j.quote_est_hours ? `About ${j.quote_est_hours} hrs · you pay for real time` : "Flat price"}</p>
          </div>
          <p className="font-heading text-[24px] font-extrabold">{money(j.quote_total)}</p>
        </div>
        <div className="border-t border-[var(--c-border)]">
          <Fold title="Addresses & notes" summary={[`${j.stop_addresses?.length ?? 0} stops`, j.site_parking].filter(Boolean).join(" · ")}>
            <div className="flex flex-col gap-2 pb-2">
              <Stops stops={j.stop_addresses} />
              {j.site_parking && <Soft>Parking: {j.site_parking}</Soft>}
              {j.site_access && <Soft>Access: {j.site_access}</Soft>}
            </div>
          </Fold>
        </div>
      </CustomerCard>
    ) : null;

  const photos = (
    <CustomerCard>
      <p className="cust-eyebrow">Photos from your crew</p>
      <JobPhotoGallery jobId={id} />
    </CustomerCard>
  );

  function panel(i: number, current: number): React.ReactNode {
    const crewCard = <CrewCard crew={crew} poc={poc} />;
    return (
      <>
        {i === current ? heroes[s] : null}
        <div className="grid min-w-0 gap-4 md:grid-cols-2 md:[&>:only-child]:col-span-2">
          {i === 0 && requestCard}
          {i === 1 && i < current && quoteCard}
          {i === 2 && (
            <>
              {crewCard}
              {totalCard}
            </>
          )}
          {i === 3 && (
            <>
              {crewCard}
              {totalCard}
              {i === current && photos}
            </>
          )}
          {i === 4 && photos}
        </div>
      </>
    );
  }
  const stageList: Stage[] | null = stages
    ? stages.labels.map((label, i) => ({
        label,
        // Quote has nothing to look back on before it exists, and later stages are not reached yet.
        panel: i > stages.current || (i === 1 && i < stages.current && !quoteCard) ? null : panel(i, stages.current),
      }))
    : null;

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-3xl flex-col gap-4">
      <AutoRefresh seconds={15} />
      <div className="flex items-center justify-between gap-3">
        {back}
        <span className="text-[14px] font-medium text-white/60">{j.job_number}</span>
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="cust-title">{j.title || j.service || j.job_number}</h1>
        {route && <p className="cust-sub">{route}</p>}
      </div>
      {pageError ? <p role="alert" className="cust-card text-sm font-semibold text-[var(--c-danger)]">{pageError}</p> : null}
      {loadErrors.map((m) => (
        <p key={m} role="alert" className="cust-card text-sm font-semibold text-[var(--c-danger)]">Could not load part of this page: {m}</p>
      ))}

      {stageList && stages ? (
        <StageTabs stages={stageList} current={stages.current} />
      ) : (
        <CustomerCard hero>
          <p className="cust-eyebrow">Job ended</p>
          <Heading>{s === "Cancelled" ? "This job was cancelled" : "This job ended"}</Heading>
          <Soft>If that&apos;s a surprise or you have questions, contact Dispatch and we&apos;ll sort it out.</Soft>
        </CustomerCard>
      )}

      {(s === "Completed" || ENDED_STATUSES.includes(s)) && (
        <Link href={`/c/request?again=${id}`} className={s === "Completed" ? "btn ui-btn-lg w-full text-[17px]" : PRIMARY}>
          Book again
        </Link>
      )}

      <div className="flex flex-col items-center gap-3 pt-2">
        <Sheet title="More details" trigger="More details" triggerClassName="cust-link">
          <CustomerCard className="gap-0 py-1">
            <div className="border-b border-[var(--c-border)] py-3">
              <p className="text-[16px] font-bold">Customer agreement</p>
              <p className="text-[14px] text-[var(--c-muted)]">{j.agreement_signed ? "Signed" : "Not signed yet"}</p>
            </div>
            <div className="border-b border-[var(--c-border)] py-3">
              <p className="text-[16px] font-bold">Job number</p>
              <p className="text-[14px] text-[var(--c-muted)]">{j.job_number}</p>
            </div>
            {/* Damage can only happen once the crew has started. */}
            {["On the way", "Working", "Pending balance", "Completed"].includes(s) && (
              <div className="py-3">
                <ReportDamage jobId={id} />
              </div>
            )}
          </CustomerCard>
          <p className="cust-eyebrow">Activity</p>
          <CustomerCard>
            {historyRes.error ? (
              <p role="alert" className="text-sm text-[var(--c-danger)]">Could not load the history: {historyRes.error}</p>
            ) : (
              <JobHistoryPublic rows={historyRes.rows} />
            )}
          </CustomerCard>
        </Sheet>
        <Link href={`/support/new?job=${encodeURIComponent(id)}`} className="btn btn-primary ui-btn-md">
          <Icon name="chat" size={18} />
          Contact Dispatch
        </Link>
      </div>
    </div>
  );
}
