"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useGlobalTransition } from "@/lib/useGlobalTransition";
import { setNextAction } from "@/app/actions/activity";
import { setNextActionImportance } from "@/app/actions/scheduled";
import { TIME_STEP_SECONDS, chicagoDateTimeInputValue, chicagoLocalToUTCISO } from "@/lib/dates";
import DatePresets, { DEFAULT_PRESETS } from "@/components/DatePresets";
import { FOLLOW_UP_KINDS, FOLLOW_UP_LABELS, type FollowUpKind } from "@/lib/types";

type Tone = "overdue" | "today" | "upcoming" | "none";

const BADGE: Record<Tone, string> = {
  overdue: "badge-danger",
  today: "badge-warn",
  upcoming: "badge-neutral",
  none: "badge-danger",
};

/**
 * The callback, editable where it is read.
 *
 * Booking the next contact is the most frequent edit on the screen, so it
 * does not sit behind the Edit form. Date and time are split because a
 * datetime-local control is awkward on a phone.
 */
export default function NextActionCard({
  partnershipId,
  jobId,
  followUpAt,
  followUpNote,
  followUpKind,
  urgent = false,
  tone,
  dueLabel,
  /**
   * What the badge reads when nothing is booked, and whether that state is
   * worth alarming about. A finished job with no callback is the correct end
   * state; an open one is a leak.
   */
  emptyLabel = "nothing booked",
  alarmWhenEmpty = true,
  /** Zone of this record, and the next date already being walked there. */
  zoneName,
  nextZoneDay,
  /** Day offsets for the quick-pick buttons, from Settings. */
  presets = DEFAULT_PRESETS,
  children,
}: {
  partnershipId?: string;
  jobId?: string;
  followUpAt: string | null;
  followUpNote: string | null;
  followUpKind: FollowUpKind;
  /** The booked action is marked urgent. */
  urgent?: boolean;
  tone: Tone;
  dueLabel: string;
  emptyLabel?: string;
  alarmWhenEmpty?: boolean;
  zoneName?: string | null;
  nextZoneDay?: string | null;
  presets?: number[];
  children?: React.ReactNode;
}) {
  const alarming = tone === "none" && alarmWhenEmpty;
  const router = useRouter();
  const [pending, start] = useGlobalTransition();

  const initial = followUpAt ? chicagoDateTimeInputValue(followUpAt) : "";
  const [date, setDate] = useState(initial ? initial.slice(0, 10) : "");
  const [time, setTime] = useState(initial ? initial.slice(11, 16) : "09:00");
  const [note, setNote] = useState(followUpNote ?? "");
  // A quote change request is booked by the system, not picked from this list.
  const bookedKind: FollowUpKind = FOLLOW_UP_LABELS[followUpKind] ? followUpKind : "call";
  const [kind, setKind] = useState<FollowUpKind>(bookedKind);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty =
    (date ? `${date}T${time || "09:00"}` : "") !== initial ||
    note !== (followUpNote ?? "") ||
    kind !== bookedKind;

  function save(nextDate = date, nextTime = time, nextNote = note, nextKind = kind) {
    start(async () => {
      setError(null);
      const iso = nextDate ? chicagoLocalToUTCISO(`${nextDate}T${nextTime || "09:00"}`) : null;
      const res = await setNextAction(
        partnershipId ? { partnership_id: partnershipId } : { job_id: jobId },
        iso,
        nextNote,
        nextKind,
      );
      // The result used to be discarded, so a failed write left the card
      // showing "unsaved" with no explanation and the edit quietly lost.
      if (!res.ok) {
        setError(res.error ?? "Could not save.");
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
      router.refresh();
    });
  }

  function toggleUrgent() {
    start(async () => {
      setError(null);
      const res = await setNextActionImportance(
        partnershipId ? { partnership_id: partnershipId } : { job_id: jobId },
        !urgent,
      );
      if (!res.ok) {
        setError(res.error ?? "Could not change this.");
        return;
      }
      router.refresh();
    });
  }

  /** Quick-set writes immediately: one tap should be the whole interaction. */
  function inDays(days: number) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const pad = (n: number) => String(n).padStart(2, "0");
    const next = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    setDate(next);
    setTime("09:00");
    save(next, "09:00", note, kind);
  }

  return (
    <section className="ui-card !p-0">
      <div className="section-title flex items-center justify-between gap-2">
        <span>
          Next action
          {urgent && followUpAt && (
            <span className="badge ml-2 border-[var(--c-danger)] text-[10px] text-[var(--c-danger)]">
              Urgent
            </span>
          )}
        </span>
        <span
          className={`badge ${
            tone === "none"
              ? alarming
                ? BADGE.none
                : BADGE.upcoming
              : BADGE[tone]
          }`}
        >
          {tone === "none" ? emptyLabel : dueLabel}
        </span>
      </div>

      <div className="card-pad">
        {followUpAt && tone !== "none" && (
          <div className="mb-3 flex items-center gap-3 rounded-[var(--r-input)] bg-[var(--c-warn-soft)] p-3">
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden className="shrink-0 text-[var(--c-warn)]">
              <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.8" />
              <path d="M10 6v4l2.5 1.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-[var(--c-text)]">{followUpNote || "Next action"}</p>
              <p className="text-[14px] text-[var(--c-warn)]">{dueLabel}</p>
            </div>
          </div>
        )}
        <div className="field">
          <span className="label">What kind</span>
          <div className="-mx-1 flex gap-1 overflow-x-auto px-1 [&>*]:shrink-0">
            {FOLLOW_UP_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                className={`btn btn-sm ${kind === k ? "btn-primary" : ""}`}
                onClick={() => {
                  setKind(k);
                  if (date) save(date, time, note, k);
                }}
              >
                {FOLLOW_UP_LABELS[k].noun}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
          <div className="field">
            <label className="label" htmlFor="na-date">{FOLLOW_UP_LABELS[kind].when}</label>
            <input
              id="na-date"
              type="date"
              className="input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              onBlur={() => dirty && save()}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="na-time">At</label>
            <input
              id="na-time"
              type="time" step={TIME_STEP_SECONDS}
              className="input"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              onBlur={() => dirty && save()}
            />
          </div>
        </div>

        <div className="field">
          <label className="label" htmlFor="na-note">What for</label>
          <input
            id="na-note"
            className="input"
            value={note}
            placeholder="Ask about the Q1 referral push"
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => dirty && save()}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <DatePresets presets={presets} onPick={inDays} disabled={pending} />
          {/* Booking a visit is really choosing which run it joins, so the
              useful date is "when am I next in that neighbourhood". */}
          {kind === "visit" && nextZoneDay && nextZoneDay !== date && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={pending}
              onClick={() => {
                setDate(nextZoneDay);
                save(nextZoneDay, time, note, kind);
              }}
            >
              Next {zoneName ?? "zone"} day
            </button>
          )}
          {followUpAt && (
            <button type="button" className="btn btn-sm" disabled={pending} onClick={toggleUrgent}>
              {urgent ? "Mark normal" : "Mark urgent"}
            </button>
          )}
          {date && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={pending}
              onClick={() => {
                setDate("");
                save("", time, note);
              }}
            >
              Clear
            </button>
          )}
          {dirty && !pending && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => save()}>
              Save next action
            </button>
          )}
          <span className="self-center text-xs text-[var(--c-muted)]">
            {pending ? "saving…" : saved ? "saved" : dirty ? "unsaved" : ""}
          </span>
        </div>

        {error && (
          <p className="mt-2 rounded-[12px] bg-[var(--c-danger-soft)] px-3 py-2 text-sm text-[var(--c-danger)]">
            {error}
          </p>
        )}

        {kind === "visit" && zoneName && (
          <p className="muted mt-2 text-xs">
            {nextZoneDay
              ? `You are next in ${zoneName} on ${nextZoneDay}.`
              : `Nothing else booked in ${zoneName} yet — this starts the run.`}
          </p>
        )}

        {children}
      </div>
    </section>
  );
}
