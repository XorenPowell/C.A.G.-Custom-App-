import { dateLongDisplayNoYear, timeDisplay } from "@/lib/format";
import type { WorkerJobRow } from "./worker-jobs";

/** The banner colour: what kind of moment this is for the worker. */
export type StageTone = "offer" | "wait" | "info" | "go" | "bad";

/** The steps on the worker's progress track, in order. */
export const STAGE_STEPS = ["Taken", "Crew", "Time", "Booked", "Day of", "Done"] as const;

export type WorkerStage = {
  /** Short word for job cards: "Seat held", "Crew full", "Time set", "Booked", "Today"… */
  short: string;
  /** The banner's headline. */
  title: string;
  /** What is true and what to do next. */
  sub: string;
  tone: StageTone;
  /** Index into STAGE_STEPS of the current step; -1 hides the track (offers, endings). */
  step: number;
};

/** Today's date in the business's time zone, as YYYY-MM-DD. */
function todayLocal(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
}

function whenLine(j: Pick<WorkerJobRow, "job_date" | "arrival_time" | "arrival_end_time">): string {
  const day = j.job_date ? dateLongDisplayNoYear(j.job_date) : "";
  const from = j.arrival_time ? timeDisplay(j.arrival_time) : "";
  const to = j.arrival_end_time ? timeDisplay(j.arrival_end_time) : "";
  return [day, from && (to ? `${from} – ${to}` : from)].filter(Boolean).join(", ");
}

/**
 * Where a job is, from the worker's side: one stage with a headline, a line
 * on what happens next, a colour and a place on the track. Replaces the one
 * word "Scheduled", which covered crew-full, waiting-on-deposit and booked
 * alike, so a worker could not tell anything had changed.
 */
export function workerStage(
  j: Pick<
    WorkerJobRow,
    | "status"
    | "worker_status"
    | "on_crew"
    | "offer_outcome"
    | "seats_needed"
    | "seats_taken"
    | "time_set"
    | "job_date"
    | "arrival_time"
    | "arrival_end_time"
  >,
): WorkerStage {
  const when = whenLine(j);

  if (!j.on_crew) {
    if (j.offer_outcome === "offered") {
      return { short: "Offer", title: "You have an offer", sub: "Take it before it passes to the next worker.", tone: "offer", step: -1 };
    }
    if (j.worker_status === "Open board") {
      return { short: "Open job", title: "Open job", sub: "First to take it gets the seat.", tone: "offer", step: -1 };
    }
    return { short: j.worker_status, title: j.worker_status, sub: "", tone: "info", step: -1 };
  }

  switch (j.status) {
    case "Cancelled":
    case "Lost":
    case "Rejected":
    case "Archived":
      return { short: "Cancelled", title: "This job was cancelled", sub: "You don't need to go.", tone: "bad", step: -1 };
    case "time_changed":
      return { short: "New time", title: "New time: can you make it?", sub: `Now ${when}. Answer below so the job stays booked.`, tone: "bad", step: 2 };
    case "Completed":
      return { short: "Done", title: "Job done and paid", sub: "Your pay goes in your next payout.", tone: "go", step: 6 };
    case "Pending balance":
      return { short: "Done", title: "Nice work: job done", sub: "Waiting on the customer's balance, then it's in your next payout.", tone: "go", step: 5 };
    case "Working":
      return { short: "Working", title: "Working", sub: "When the work is done, take the After photo.", tone: "go", step: 4 };
    case "On the way":
      return { short: "On the way", title: "On the way", sub: "At the address? Take the arrival photo. It starts your clock.", tone: "info", step: 4 };
    case "Booked":
      if (j.job_date === todayLocal()) {
        return { short: "Today", title: `Today${j.arrival_time ? ` · arrive ${timeDisplay(j.arrival_time)}` : ""}`, sub: "Slide when you're heading out.", tone: "go", step: 4 };
      }
      return { short: "Booked", title: "Booked: you're working this job", sub: `Deposit paid. ${when}.`, tone: "go", step: 4 };
    case "Assigned":
    case "Pending deposit":
      if (j.time_set) {
        return {
          short: "Time set",
          title: `Start time: ${when}`,
          sub: "Not booked yet: waiting on the customer's deposit. Hold this time.",
          tone: "info",
          step: 3,
        };
      }
      return { short: "Crew full", title: "Crew is full", sub: "Waiting for the start time to be set. We'll notify you.", tone: "wait", step: 2 };
    case "Quote accepted": {
      const open = Math.max(0, j.seats_needed - j.seats_taken);
      return {
        short: "Seat held",
        title: "Your seat is held",
        sub: open > 0
          ? `Waiting for ${open} more worker${open === 1 ? "" : "s"}. The start time comes next.`
          : "The crew is filling. The start time comes next.",
        tone: "wait",
        step: 1,
      };
    }
    default:
      return { short: j.worker_status, title: j.worker_status, sub: "", tone: "info", step: -1 };
  }
}
