/**
 * Display maps only: which badge tone and which track step a status shows.
 * They change how a status looks, never what a user can do. An unknown
 * status gets a neutral badge and no track.
 */
import type { BadgeTone } from "./Badge";

const STATUS_TONE: Record<string, BadgeTone> = {
  Quoted: "accent",
  "Quote accepted": "accent",
  "Open board": "accent",
  Booked: "good",
  "On the way": "live",
  Working: "live",
  "Pending balance": "warn",
  Completed: "neutral",
  Cancelled: "danger",
  Lost: "danger",
  Rejected: "danger",
};

export function statusTone(status: string | null | undefined): BadgeTone {
  return (status && STATUS_TONE[status]) || "neutral";
}

/** Statuses where the job is over without being done. */
export const ENDED_STATUSES = ["Cancelled", "Lost", "Rejected"];

/** Statuses before a quote exists. */
export const PRE_QUOTE_STATUSES = ["Inquiry", "Assigning", "Queued", "Pending review", "Being reviewed"];

/**
 * The customer's five-stage strip: where a status sits (zero-based) and the
 * stage names. The third reads Deposit until the job is booked, the last
 * reads Pay while the bill is open. Null when the status is not on the strip.
 */
export function customerStages(status: string | null | undefined): { labels: string[]; current: number } | null {
  const labels = ["Request", "Quote", "Deposit", "Job day", "Done"];
  if (!status) return null;
  if (PRE_QUOTE_STATUSES.includes(status)) return { labels, current: 0 };
  if (status === "Quoted") return { labels, current: 1 };
  if (["Quote accepted", "Assigned", "Pending deposit"].includes(status)) return { labels, current: 2 };
  if (status === "Booked" || status === "time_changed") return { labels: [...labels.slice(0, 2), "Booked", ...labels.slice(3)], current: 2 };
  if (status === "On the way" || status === "Working") return { labels, current: 3 };
  if (status === "Pending balance") return { labels: [...labels.slice(0, 4), "Pay"], current: 4 };
  if (status === "Completed") return { labels, current: 4 };
  return null;
}
