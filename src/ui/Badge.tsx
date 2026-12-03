import type { ReactNode } from "react";

export const BADGE_TONES = ["neutral", "accent", "good", "warn", "danger", "live"] as const;
export type BadgeTone = (typeof BADGE_TONES)[number];

/** Unknown tones render as neutral, never crash. */
export function toBadgeTone(tone: string | null | undefined): BadgeTone {
  return (BADGE_TONES as readonly string[]).includes(tone ?? "") ? (tone as BadgeTone) : "neutral";
}

export default function Badge({ tone, children }: { tone?: string | null; children: ReactNode }) {
  return (
    <span className={`badge badge-${toBadgeTone(tone)} inline-flex h-6 items-center`}>{children}</span>
  );
}
