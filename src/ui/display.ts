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

/** The customer's four-step track. */
export const CUSTOMER_TRACK = [
  { key: "Booked", label: "Booked" },
  { key: "On the way", label: "On the way" },
  { key: "Working", label: "Working" },
  { key: "Completed", label: "Completed" },
] as const;

/** Zero-based step of a status on the track, or -1 when the status is not on it. */
export function trackIndex(status: string | null | undefined): number {
  return CUSTOMER_TRACK.findIndex((s) => s.key === status);
}
