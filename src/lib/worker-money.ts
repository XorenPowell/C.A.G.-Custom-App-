import "server-only";
import { createClient } from "@/lib/supabase/server";
import { resolveRange } from "@/lib/dates";

export type PayMethod = {
  id: string;
  kind: "zelle" | "cashapp" | "venmo" | "ach" | "other";
  handle: string | null;
  label: string | null;
  is_preferred: boolean;
  ach_holder: string | null;
  ach_bank: string | null;
  ach_account_last4: string | null;
  ach_routing_last4: string | null;
};

export const PAY_KINDS = [
  { kind: "zelle", slug: "zelle", label: "Zelle", handleLabel: "Phone or email on your Zelle" },
  { kind: "cashapp", slug: "cash-app", label: "Cash App", handleLabel: "Your $cashtag" },
  { kind: "venmo", slug: "venmo", label: "Venmo", handleLabel: "Your Venmo username" },
  { kind: "ach", slug: "bank", label: "ACH bank transfer", handleLabel: "" },
  { kind: "other", slug: "other", label: "Other", handleLabel: "How to pay you" },
] as const;

export type PayKind = (typeof PAY_KINDS)[number];

/** The masked value shown to the worker: "•••• 1234", or the handle. */
export function maskedLine(m: PayMethod): string {
  if (m.kind === "ach") return `${m.ach_bank ?? "Bank"} · •••• ${m.ach_account_last4 ?? "????"}`;
  return m.handle ?? "";
}

export async function getMyPayMethods(): Promise<PayMethod[]> {
  const supabase = await createClient();
  const { data: eid } = await supabase.rpc("my_entity_id");
  if (!eid) return [];
  const { data, error } = await supabase
    .from("worker_payout_methods")
    .select("id, kind, handle, label, is_preferred, ach_holder, ach_bank, ach_account_last4, ach_routing_last4")
    .eq("entity_id", eid)
    .order("created_at");
  if (error) throw new Error(error.message);
  return (data ?? []) as PayMethod[];
}

export type Unavailable = {
  id: string;
  on_date: string | null;
  end_date: string | null;
  weekday: number | null;
  start_time: string | null;
  end_time: string | null;
  label: string | null;
};

export async function getMyUnavailable(): Promise<Unavailable[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("entity_unavailability")
    .select("id, on_date, end_date, weekday, start_time, end_time, label")
    .order("weekday", { nullsFirst: false })
    .order("on_date", { nullsFirst: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Unavailable[];
}

export type EarningRow = {
  job_worker_id: string;
  job_id: string;
  job_number: string;
  title: string | null;
  job_date: string | null;
  pay_type: "hourly" | "flat";
  hours: number | null;
  gross_pay: number;
  net_pay: number;
  job_status: string;
  pay_status: string;
};

export async function getMyEarnings(): Promise<EarningRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_earnings");
  if (error) throw new Error(error.message);
  return ((data ?? []) as EarningRow[]).map((r) => ({
    ...r,
    hours: r.hours === null ? null : Number(r.hours),
    gross_pay: Number(r.gross_pay),
    net_pay: Number(r.net_pay),
  }));
}

/** Totals of the already-calculated net pay, by Chicago calendar period. */
export function earningTotals(rows: EarningRow[]) {
  const week = resolveRange("This Week");
  const month = resolveRange("This Month");
  const year = (resolveRange("This Month").start ?? "").slice(0, 4);
  const sum = (f: (d: string) => boolean) =>
    Math.round(rows.reduce((t, r) => (r.job_date && f(r.job_date.slice(0, 10)) ? t + r.net_pay : t), 0) * 100) / 100;
  return {
    week: sum((d) => !!week.start && !!week.end && d >= week.start && d <= week.end),
    month: sum((d) => !!month.start && !!month.end && d >= month.start && d <= month.end),
    year: sum((d) => d.startsWith(year)),
  };
}

export type PastJob = {
  job_id: string;
  job_number: string;
  title: string | null;
  service: string | null;
  job_date: string | null;
  status: string;
};

export async function getMyPastJobs(): Promise<PastJob[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_past_jobs");
  if (error) throw new Error(error.message);
  return (data ?? []) as PastJob[];
}

export type RemovedJob = {
  job_id: string;
  job_number: string;
  title: string | null;
  job_date: string | null;
  removed_at: string;
  reason: string | null;
};

export async function getMyRemovedJobs(): Promise<{ rows: RemovedJob[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_removed_jobs");
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as RemovedJob[], error: null };
}

// ---------- staff views of one worker (Roster) ------------------------------------

/** The "can't work" blocks one worker set. Staff read them through RLS. */
export async function getEntityUnavailable(
  entityId: string,
): Promise<{ rows: Unavailable[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("entity_unavailability")
    .select("id, on_date, end_date, weekday, start_time, end_time, label")
    .eq("entity_id", entityId)
    .order("weekday", { nullsFirst: false })
    .order("on_date", { nullsFirst: false });
  return { rows: (data ?? []) as Unavailable[], error: error?.message ?? null };
}

/** One worker's payout methods, masked. Shown to the Local Admin on the Roster. */
export async function getEntityPayMethods(
  entityId: string,
): Promise<{ rows: PayMethod[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("worker_payout_methods")
    .select("id, kind, handle, label, is_preferred, ach_holder, ach_bank, ach_account_last4, ach_routing_last4")
    .eq("entity_id", entityId)
    .order("is_preferred", { ascending: false })
    .order("created_at");
  return { rows: (data ?? []) as PayMethod[], error: error?.message ?? null };
}
