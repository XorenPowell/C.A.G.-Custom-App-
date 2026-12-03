import { money } from "@/lib/format";
import { netWorkerPay } from "@/lib/calc";

export type ArrivalWindow = { date: string; start: string | null; end: string | null };

/** One row of v_worker_jobs, as the worker screens read it. */
export type WorkerJobRow = {
  job_id: string;
  job_number: string;
  title: string | null;
  service: string | null;
  zone: string | null;
  status: string;
  worker_status: string;
  job_date: string | null;
  arrival_time: string | null;
  on_crew: boolean;
  my_job_worker_id: string | null;
  offer_outcome: string | null;
  expires_at: string | null;
  /** When I opened my offer (the accept clock started), and any Need time I asked for. */
  offer_opened_at: string | null;
  offer_held_at: string | null;
  offer_hold_minutes: number | null;
  /** The customer's arrival windows: the limits for my availability. */
  arrival_windows: ArrivalWindow[] | null;
  seats_needed: number;
  seats_taken: number;
  /** How many seats my entity fills on this job, and whether I am a crew (migration 077). */
  my_seat_count: number;
  my_entity_kind: "individual" | "crew" | "vendor" | null;
  /** The crew members I named for this job. */
  my_member_ids: string[] | null;
  stop_count: number;
  estimated_pay: number | null;
  quote_type: "fixed" | "estimate" | null;
  quote_hourly_rate: number | null;
  quote_min_hours: number | null;
  quote_est_hours: number | null;
  transfer_fee_percent: number;
};

export const WORKER_LIST_COLUMNS =
  "job_id, job_number, title, service, zone, status, worker_status, job_date, arrival_time, on_crew, " +
  "my_job_worker_id, offer_outcome, expires_at, offer_opened_at, offer_held_at, offer_hold_minutes, arrival_windows, seats_needed, seats_taken, my_seat_count, my_entity_kind, my_member_ids, stop_count, estimated_pay, quote_type, " +
  "quote_hourly_rate, quote_min_hours, quote_est_hours, transfer_fee_percent";

/** What the worker is paid, after the transfer fee, and how. */
export function payLine(j: WorkerJobRow): string | null {
  if (j.estimated_pay === null) return null;
  const net = money(netWorkerPay(Number(j.estimated_pay), j.transfer_fee_percent));
  if (j.quote_type === "estimate" && !j.on_crew) {
    const rate = money(netWorkerPay(Number(j.quote_hourly_rate ?? 0), j.transfer_fee_percent));
    return `${net} est · ${rate}/hr, min ${j.quote_min_hours ?? 0} hrs`;
  }
  return `${net}${j.quote_type === "fixed" ? " flat" : ""}`;
}
