import { createClient } from "@/lib/supabase/server";
import { chicagoDateOf, type DateRange } from "@/lib/dates";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Dashboard aggregation.
 *
 * The date range is applied in SQL, then the (already small) result set is
 * aggregated in memory. Several different date fields are in play and the
 * screen labels which is which:
 *   - business activity  -> date_of_invoice, falling back to arrival_date
 *     then created_at, matching how the job_financials view derives
 *     week/month. Drives volume (jobsCompleted/Booked/Cancelled) and revenue.
 *   - commission         -> completed_at (stamped by trigger the moment a
 *     job's status becomes Completed), NOT business activity date — you
 *     don't earn the commission until the job is actually done. A job with
 *     no completed_at (shouldn't happen for a Completed job, but just in
 *     case) never counts toward commission.
 *   - demand generation  -> created_at, because an inquiry is generated when
 *     it arrives, not when it is invoiced
 *   - partnerships       -> every partnership counts, at whatever stage
 *     (Visited/Developing/Mature) it's currently at. Developing/Mature
 *     counts are scoped by developing_at/mature_at — stamped once, the
 *     first time a partnership ever reached that stage — so a partnership
 *     that has since moved on still counts toward the period it originally
 *     got there. Cards/fliers dropped and the tier/stage breakdowns stay
 *     live-snapshot running totals across the whole book, not range-scoped.
 */

type JobRow = {
  id: string;
  status: string;
  service_category_id: string | null;
  inquiry_source_id: string | null;
  partnership_id: string | null;
  date_of_invoice: string | null;
  arrival_date: string | null;
  created_at: string;
  completed_at: string | null;
  total_invoice_paid: number;
  archived_from_status?: string | null;
};

const JOB_COLUMNS =
  "id, status, archived_from_status, service_category_id, inquiry_source_id, partnership_id, date_of_invoice, arrival_date, created_at, completed_at, total_invoice_paid";

/**
 * Archiving hides a job from lists, not from the numbers: an archived job
 * counts as the status it had when it was archived (a completed job archived
 * later is still revenue).
 */
function unarchive(rows: JobRow[]): JobRow[] {
  return rows.map((j) =>
    j.status === "Archived" && j.archived_from_status ? { ...j, status: j.archived_from_status } : j,
  );
}

/** Reads every matching row, in pages, so nothing is silently truncated. */
async function pageAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[]> {
  const size = 1000;
  const out: T[] = [];
  for (let page = 0; page < 50; page++) {
    const { data, error } = await build(page * size, page * size + size - 1);
    if (error) throw new Error(String((error as { message?: string }).message ?? error));
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < size) break;
  }
  return out;
}

/** The date a job counts on for business activity (volume, revenue — not commission). */
function activityDate(j: JobRow): string {
  return (j.date_of_invoice ?? j.arrival_date ?? j.created_at).slice(0, 10);
}

function within(date: string | null, r: DateRange): boolean {
  if (!date) return false;
  const d = date.slice(0, 10);
  if (r.start && d < r.start) return false;
  if (r.end && d > r.end) return false;
  return true;
}

function tally(
  rows: { key: string | null; value: number }[],
  names: Map<string, string>,
): { label: string; value: number }[] {
  const map = new Map<string, number>();
  for (const r of rows) {
    const label = r.key ? (names.get(r.key) ?? "Unknown") : "Unassigned";
    map.set(label, (map.get(label) ?? 0) + r.value);
  }
  return [...map.entries()].map(([label, value]) => ({ label, value }));
}

export type DashboardData = {
  jobsCompleted: number;
  jobsBooked: number;
  jobsCancelled: number;
  completedByCategory: { label: string; value: number }[];

  totalRevenue: number;
  /** The real, waterfall-adjusted commission take across the range. */
  totalCommission: number;
  avgCommissionPerJob: number;
  revenueByCategory: { label: string; value: number }[];

  inquiriesGenerated: number;
  conversionRate: number;
  inquiriesBySource: { label: string; value: number }[];

  developingPartnerships: number;
  maturePartnerships: number;
  referralsProduced: number;
  cardsDropped: number;

  partnershipsByTier: { label: string; value: number }[];
  partnershipsByStage: { label: string; value: number }[];

  repeatCustomerRate: number;
};

export async function getDashboard(
  range: DateRange,
  names: Map<string, string>,
): Promise<DashboardData> {
  const supabase = await createClient();

  const jobs = unarchive(await fetchJobsInRange(supabase, range));
  const jobIds = jobs.map((j) => j.id);

  const financials = await fetchFinancials(supabase, jobIds);

  // Cards used to be a lifetime running total on each partnership, so
  // "cards dropped" ignored the range selector entirely. Every drop is
  // dated now, so the figure finally answers the question actually asked
  // of it: how many went out in this period.
  const [visitCardsRes, f2fCardsRes] = await Promise.all([
    supabase.from("activity").select("occurred_at, cards_dropped").not("cards_dropped", "is", null),
    supabase.from("face_to_face_conversations").select("occurred_at, cards_dropped").gt("cards_dropped", 0),
  ]);
  const cardsDropped =
    ((visitCardsRes.data ?? []) as { occurred_at: string; cards_dropped: number }[])
      .filter((r) => within(r.occurred_at, range))
      .reduce((s, r) => s + r.cards_dropped, 0) +
    ((f2fCardsRes.data ?? []) as { occurred_at: string; cards_dropped: number }[])
      .filter((r) => within(r.occurred_at, range))
      .reduce((s, r) => s + r.cards_dropped, 0);

  const partnerships = await pageAll<{
    id: string;
    status_id: string | null;
    last_contact: string | null;
    tier_id: string | null;
    developing_at: string | null;
    mature_at: string | null;
  }>((from, to) =>
    supabase
      .from("partnerships")
      .select(
        "id, status_id, last_contact, tier_id, developing_at, mature_at",
      )
      .range(from, to),
  );

  // ---- volume, revenue: scoped by activity date ----------------------------
  const activity = jobs.filter((j) => within(activityDate(j), range));
  const completed = activity.filter((j) => j.status === "Completed");

  const totalRevenue = completed.reduce((s, j) => s + Number(j.total_invoice_paid ?? 0), 0);

  // ---- commission: scoped by completion date, not business activity -------
  // A job isn't earned until it's actually done — dated by completed_at
  // (stamped by trigger when status becomes Completed), independent of
  // whichever activity-date job happens to also fall in range above.
  const completedByCompletionDate = jobs.filter(
    (j) => j.status === "Completed" && j.completed_at && within(chicagoDateOf(j.completed_at), range),
  );
  const totalCommission = completedByCompletionDate.reduce(
    (s, j) => s + Number(financials.get(j.id)?.commission_amount ?? 0),
    0,
  );

  // ---- demand generation: scoped by created_at ----------------------------
  const created = jobs.filter((j) => within(j.created_at.slice(0, 10), range));
  const inquiriesGenerated = created.length;

  const repeatCount = completed.filter(
    (j) => financials.get(j.id)?.repeat_customer,
  ).length;

  return {
    jobsCompleted: completed.length,
    jobsBooked: activity.filter((j) => j.status === "Booked").length,
    jobsCancelled: activity.filter((j) => j.status === "Cancelled").length,
    completedByCategory: tally(
      completed.map((j) => ({ key: j.service_category_id, value: 1 })),
      names,
    ),

    totalRevenue,
    totalCommission,
    avgCommissionPerJob: completedByCompletionDate.length
      ? totalCommission / completedByCompletionDate.length
      : 0,
    revenueByCategory: tally(
      completed.map((j) => ({
        key: j.service_category_id,
        value: Number(j.total_invoice_paid ?? 0),
      })),
      names,
    ),

    inquiriesGenerated,
    conversionRate: inquiriesGenerated ? (completed.length / inquiriesGenerated) * 100 : 0,
    inquiriesBySource: tally(
      created.map((j) => ({ key: j.inquiry_source_id, value: 1 })),
      names,
    ),

    developingPartnerships: partnerships.filter((p) => within(p.developing_at, range)).length,
    maturePartnerships: partnerships.filter((p) => within(p.mature_at, range)).length,
    referralsProduced: created.filter((j) => j.partnership_id).length,
    cardsDropped,
    partnershipsByTier: tally(
      partnerships.map((p) => ({ key: p.tier_id, value: 1 })),
      names,
    ),
    partnershipsByStage: tally(
      partnerships.map((p) => ({ key: p.status_id, value: 1 })),
      names,
    ),

    repeatCustomerRate: completed.length ? (repeatCount / completed.length) * 100 : 0,
  };
}

async function fetchJobsInRange(
  supabase: SupabaseClient,
  range: DateRange,
): Promise<JobRow[]> {
  if (!range.start && !range.end) {
    return pageAll<JobRow>((from, to) =>
      supabase.from("jobs").select(JOB_COLUMNS).range(from, to),
    );
  }

  // A job is relevant if any of its candidate dates lands in the range. This
  // net only needs to be a superset — within()/chicagoDateOf() downstream do
  // the precise, timezone-correct cut.
  const clauses: string[] = [];
  const bound = (col: string) =>
    [range.start ? `${col}.gte.${range.start}` : null, range.end ? `${col}.lte.${range.end}` : null]
      .filter(Boolean)
      .join(",");

  for (const col of ["date_of_invoice", "arrival_date"]) {
    clauses.push(`and(${bound(col)})`);
  }
  // created_at and completed_at are timestamps; widen the upper bound to
  // cover the whole end day.
  for (const col of ["created_at", "completed_at"]) {
    const tsBound = [
      range.start ? `${col}.gte.${range.start}` : null,
      range.end ? `${col}.lt.${nextDay(range.end)}` : null,
    ]
      .filter(Boolean)
      .join(",");
    clauses.push(`and(${tsBound})`);
  }

  return pageAll<JobRow>((from, to) =>
    supabase.from("jobs").select(JOB_COLUMNS).or(clauses.join(",")).range(from, to),
  );
}

function nextDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

async function fetchFinancials(
  supabase: SupabaseClient,
  jobIds: string[],
): Promise<Map<string, { commission_amount: number; repeat_customer: boolean }>> {
  const map = new Map<string, { commission_amount: number; repeat_customer: boolean }>();
  if (jobIds.length === 0) return map;

  for (let i = 0; i < jobIds.length; i += 500) {
    const chunk = jobIds.slice(i, i + 500);
    const { data } = await supabase
      .from("job_financials")
      .select("job_id, commission_amount, repeat_customer")
      .in("job_id", chunk);
    for (const row of (data ?? []) as {
      job_id: string;
      commission_amount: number;
      repeat_customer: boolean;
    }[]) {
      map.set(row.job_id, {
        commission_amount: Number(row.commission_amount ?? 0),
        repeat_customer: !!row.repeat_customer,
      });
    }
  }
  return map;
}
