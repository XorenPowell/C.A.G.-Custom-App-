import { money } from "@/lib/format";
import { netWorkerPay } from "@/lib/calc";

export type ArrivalWindow = { date: string; start: string | null; end: string | null };

export type OpenSeat = {
  id: string;
  role: string | null;
  pay_type: "hourly" | "flat";
  rate: number;
  est_hours: number;
  min_hours: number | null;
  /** The seat's pay before the transfer fee. */
  pay: number;
};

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
  /** The confirmed arrival window's end, once the start time is set. */
  arrival_end_time: string | null;
  /** The start time is set (confirmed), by the crew's availability or the dispatcher (migration 094). */
  time_set: boolean;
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
  /** Whether I am an individual or a crew (migration 077). */
  my_entity_kind: "individual" | "crew" | "vendor" | null;
  /** My seat's role, once I am on the job. */
  my_seat_role: string | null;
  /** The seats still open on the ticket, each with its role and pay (migration 078). */
  open_seats: OpenSeat[] | null;
  /** Seats my crew's people fill (I am the crew leader). */
  my_crew_seats: { id: string; role: string | null; member_id: string; member_name: string }[] | null;
  stop_count: number;
  /** Be online by (migration 084), and my crew roles. */
  be_online_by: string | null;
  my_is_leader: boolean;
  my_is_point_of_contact: boolean;
  estimated_pay: number | null;
  quote_type: "fixed" | "estimate" | null;
  quote_hourly_rate: number | null;
  quote_min_hours: number | null;
  quote_est_hours: number | null;
  transfer_fee_percent: number;
};

export const WORKER_LIST_COLUMNS =
  "job_id, job_number, title, service, zone, status, worker_status, job_date, arrival_time, arrival_end_time, time_set, on_crew, " +
  "my_job_worker_id, offer_outcome, expires_at, offer_opened_at, offer_held_at, offer_hold_minutes, arrival_windows, seats_needed, seats_taken, my_entity_kind, my_seat_role, open_seats, my_crew_seats, stop_count, be_online_by, my_is_leader, my_is_point_of_contact, estimated_pay, quote_type, " +
  "quote_hourly_rate, quote_min_hours, quote_est_hours, transfer_fee_percent";

/** What the worker is paid, after the transfer fee, and how. */
export function payLine(j: WorkerJobRow): string | null {
  if (j.estimated_pay === null) return null;
  const net = money(netWorkerPay(Number(j.estimated_pay), j.transfer_fee_percent));
  if (!j.on_crew) {
    // Before taking it: the open seats' pay, which can differ seat to seat.
    const seats = j.open_seats ?? [];
    return seats.length > 1 ? `up to ${net}` : `${net}${seats[0]?.pay_type === "flat" ? " flat" : " est"}`;
  }
  return net;
}

/** One seat's pay as the worker gets it: "$65.00/hr · est 4 hrs (min 2)" or "$196.00 flat". */
export function seatLine(st: OpenSeat, feePercent: number): string {
  if (st.pay_type === "flat") return `${money(netWorkerPay(Number(st.pay), feePercent))} flat`;
  const rate = money(netWorkerPay(Number(st.rate), feePercent));
  const min = st.min_hours ? ` (min ${st.min_hours})` : "";
  return `${rate}/hr · est ${st.est_hours} hrs${min}`;
}
