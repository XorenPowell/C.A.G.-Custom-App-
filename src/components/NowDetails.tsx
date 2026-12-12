import { createClient } from "@/lib/supabase/server";
import { getJobRatings } from "@/lib/customer-ticket";
import { instantTimeDisplay, money, num } from "@/lib/format";
import type { JobFinancials } from "@/lib/types";
import PayLinkControls from "@/components/PayLinkControls";
import { DEPOSIT_PERCENT } from "@/lib/payments";

export type NowSeat = {
  id: string;
  first_name: string;
  /** Hours on the seat (regular + travel + other); null for a flat seat. */
  hours: number | null;
};

export type NowPayment = {
  status: string | null;
  pay_url: string | null;
  amount_invoiced: number | null;
  amount_paid: number | null;
} | null;

type Slide = { job_worker_id: string; kind: "online" | "arrive" | "leave" | "complete"; stop_position: number | null; occurred_at: string };

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1 ${strong ? "font-bold" : ""}`}>
      <dt className="min-w-0 text-[var(--c-muted)]">{label}</dt>
      <dd className="mono shrink-0 text-[var(--c-text)]">{value}</dd>
    </div>
  );
}

function Box({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-t border-[var(--c-border)] pt-3">
      <span className="text-[12px] font-semibold uppercase tracking-[0.72px] text-[var(--c-muted)]">{title}</span>
      {children}
    </div>
  );
}

function BalanceBox({ jobId, balance }: { jobId: string; balance: NowPayment }) {
  return (
    <Box title="Balance so far">
      <dl className="text-[14px]">
        <Row label="Link amount" value={balance?.amount_invoiced != null ? money(balance.amount_invoiced) : "Not made"} />
      </dl>
      <PayLinkControls jobId={jobId} url={balance?.pay_url ?? null} kind="balance" />
    </Box>
  );
}

function where(slides: Slide[]): string {
  const last = slides[slides.length - 1];
  if (!last) return "Not started";
  const stop = last.stop_position != null ? ` stop ${last.stop_position}` : "";
  if (last.kind === "online") return `On the way at ${instantTimeDisplay(last.occurred_at)}`;
  if (last.kind === "arrive") return `Arrived at${stop || " the job"}`;
  if (last.kind === "leave") return `Left${stop || " the job"}`;
  return "Completed";
}

/**
 * The key data for the job's current step, read-only, inside the Now card.
 * Money comes from the job_financials view (read on the page); nothing here
 * works out an amount.
 */
export default async function NowDetails({
  jobId,
  status,
  quoteType,
  financials,
  payment,
  balance = null,
  seats,
  totalInvoicePaid,
  completedAt = null,
}: {
  /** When the job moved to Completed (jobs.completed_at). */
  completedAt?: string | null;
  jobId: string;
  status: string;
  quoteType: "fixed" | "estimate" | null;
  financials: JobFinancials | null;
  payment: NowPayment;
  balance?: NowPayment;
  seats: NowSeat[];
  totalInvoicePaid: number;
}) {
  const fail = (msg: string) => (
    <p role="alert" className="text-sm text-[var(--c-danger)]">
      Could not load this step&apos;s details: {msg}
    </p>
  );

  if (status === "Quoted") {
    if (!financials) return null;
    return (
      <Box title="What the customer sees">
        <dl className="text-[14px]">
          <Row label="Crew pay" value={money(financials.total_worker_payout)} />
          {financials.other_costs_total !== 0 && <Row label="Other costs" value={money(financials.other_costs_total)} />}
          <Row label="Service fee" value={money(financials.commission_target)} />
          <Row label="Card fee" value={money(financials.pos_fee_amount)} />
          <Row label="CAG fee" value={money(financials.cag_target)} />
          <Row label={quoteType === "estimate" ? "Estimated total" : "Total"} value={money(financials.target_total_invoice)} strong />
        </dl>
      </Box>
    );
  }

  if (status === "Pending deposit") {
    return (
      <Box title="Deposit">
        <dl className="text-[14px]">
          <Row
            label="Deposit asked"
            value={
              payment?.amount_invoiced != null
                ? money(payment.amount_invoiced)
                : financials
                  ? `${money(Math.round(financials.target_total_invoice * DEPOSIT_PERCENT) / 100)} (not asked yet)`
                  : "Not asked yet"
            }
          />
          <Row label="Payment link" value={payment?.status === "paid" ? "Paid" : payment?.pay_url ? "Sent, unpaid" : "Not made yet"} />
        </dl>
        <PayLinkControls jobId={jobId} url={payment?.pay_url ?? null} kind="deposit" />
      </Box>
    );
  }

  if (["Booked", "On the way", "Working"].includes(status)) {
    const supabase = await createClient();
    const ids = seats.map((s) => s.id);
    const [slideRes, photoRes] = await Promise.all([
      supabase.from("job_slides").select("job_worker_id, kind, stop_position, occurred_at").in("job_worker_id", ids).order("occurred_at"),
      supabase.from("job_photos").select("job_worker_id").eq("job_id", jobId),
    ]);
    const err = slideRes.error ?? photoRes.error;
    if (err) return fail(err.message);
    const slides = (slideRes.data ?? []) as Slide[];
    const photos = (photoRes.data ?? []) as { job_worker_id: string | null }[];
    if (seats.length === 0) return null;
    return (
      <>
      <Box title="Crew progress">
        <ul className="flex flex-col gap-1 text-[14px]">
          {seats.map((s) => {
            const n = photos.filter((p) => p.job_worker_id === s.id).length;
            return (
              <li key={s.id} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  <span className="font-semibold text-[var(--c-text)]">{s.first_name}</span>
                  <span className="text-[var(--c-muted)]"> · {where(slides.filter((x) => x.job_worker_id === s.id))}</span>
                </span>
                <span className="shrink-0 text-[13px] text-[var(--c-muted)]">
                  {n} {n === 1 ? "photo" : "photos"}
                </span>
              </li>
            );
          })}
        </ul>
      </Box>
      {status === "Working" && <BalanceBox jobId={jobId} balance={balance} />}
      </>
    );
  }

  if (status === "Pending balance" || status === "Completed") {
    const paid = payment?.amount_paid ?? totalInvoicePaid;
    const ratings = status === "Completed" ? await getJobRatings(jobId) : null;
    const avg =
      ratings && ratings.rows.length
        ? (ratings.rows.reduce((t, r) => t + r.stars, 0) / ratings.rows.length).toFixed(1)
        : null;
    return (
      <Box title={status === "Completed" ? "Summary" : "Money check"}>
        <dl className="text-[14px]">
          {status === "Pending balance" &&
            seats.map((s) => (
              <Row key={s.id} label={s.first_name} value={s.hours != null ? `${num(s.hours)} hrs` : "Flat"} />
            ))}
          <Row label="Total" value={financials ? money(financials.target_total_invoice) : "—"} strong />
          <Row label="Paid" value={money(paid)} />
          {payment?.status && <Row label="Payment" value={payment.status.replace(/_/g, " ")} />}
          {status === "Pending balance" && balance?.amount_invoiced != null && (
            <Row label="Balance link" value={`${money(balance.amount_invoiced)}${balance.status === "paid" ? ", paid" : ""}`} />
          )}
          {status === "Completed" && completedAt && <Row label="Completed" value={instantTimeDisplay(completedAt)} />}
          {status === "Completed" && <Row label="Rating" value={ratings?.error ? "Could not load" : avg ? `${avg} of 5` : "None yet"} />}
        </dl>
        {status === "Pending balance" && <PayLinkControls jobId={jobId} url={balance?.pay_url ?? null} kind="balance" />}
      </Box>
    );
  }
  return null;
}
