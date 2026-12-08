"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setJobStatus } from "@/app/actions/job-status";
import type { StatusMove } from "@/lib/job-statuses";

/** The crew's own steps. Staff press them only when a worker's phone can't. */
const OVERRIDE_ACTIONS = new Set(["crew_on_the_way", "crew_arrives", "crew_finishes", "give_seat_back"]);
/** Never shown: filling the last seat already does this. */
const HIDDEN_ACTIONS = new Set(["fill_last_seat"]);

/** One line per status: what this step is waiting for. */
const NOW_HINT: Record<string, string> = {
  "Pending review": "A new request. Open it to start reviewing.",
  "Being reviewed": "Call or text the customer, fill in the details and each seat's pay below, then send the quote.",
  Quoted: "Waiting for the customer. Mark it accepted if they said yes by phone or text.",
  "Quote accepted": "Fill the seats in the Crew panel. The last seat moves the job to Assigned.",
  Assigned: "The crew is full. Request a deposit, or book it with no deposit.",
  "Pending deposit": "Waiting for the deposit. Mark it paid when Square shows it.",
  time_changed: "The time changed. Each worker is asked if the new time works. The job returns once everyone says yes.",
  Booked: "Booked. The crew presses On the way from their phones.",
  "On the way": "The crew is on the way. Their arrival photo starts the job.",
  Working: "The crew is working. The job moves on when every worker presses Complete.",
  "Pending balance": "Check the money below (hours, other costs, total invoice paid), then mark the balance paid.",
  Completed: "Done.",
};

/**
 * The "Now" card: the job's status, what this step needs, and the button for
 * the next step. Endings sit in their own menu so they are not pressed by
 * mistake, and the crew's own steps sit behind Override. The list of moves
 * comes from the database, which checks each one again.
 */
export default function JobStatusActions({
  jobId,
  currentStatus,
  currentIsClosed,
  moves,
  labelFor,
  endingStatuses,
  hideNowLabel = false,
}: {
  jobId: string;
  currentStatus: string;
  currentIsClosed: boolean;
  moves: StatusMove[];
  labelFor: Record<string, string>;
  /** Status codes that end a job (Cancelled, Lost, Rejected, Archived). */
  endingStatuses: string[];
  /** The ticket's Now workspace already says "Now". */
  hideNowLabel?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<StatusMove | null>(null);
  const [reason, setReason] = useState("");

  // A move onto the status the job already has (Archive on an archived job) is not offered.
  const available = moves.filter(
    (m) =>
      m.who.includes("staff") &&
      !HIDDEN_ACTIONS.has(m.action_key) &&
      m.to_status !== currentStatus &&
      (m.from_status === currentStatus ||
        m.from_status === "@" ||
        (m.from_status === "*" && !currentIsClosed)),
  );
  const endings = available.filter((m) => endingStatuses.includes(m.to_status));
  const overrides = available.filter(
    (m) => OVERRIDE_ACTIONS.has(m.action_key) && !endingStatuses.includes(m.to_status),
  );
  const main = available.filter((m) => !endings.includes(m) && !overrides.includes(m));

  function run(m: StatusMove) {
    if (m.needs_reason && reason.trim() === "") {
      setError("Give a reason first.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await setJobStatus(jobId, m.action_key, m.needs_reason ? reason : "");
      if (result.error) {
        setError(result.error);
        return;
      }
      setReasonFor(null);
      setReason("");
      router.refresh();
    });
  }

  function press(m: StatusMove) {
    if (m.needs_reason) {
      setError(null);
      setReasonFor(m);
    } else {
      run(m);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        {!hideNowLabel && (
          <span className="text-[12px] font-semibold uppercase tracking-[0.72px] text-[var(--c-muted)]">Now</span>
        )}
        <div className="font-heading text-[24px] font-extrabold leading-[1.18] tracking-[-0.36px] text-[var(--c-text)]">
          {labelFor[currentStatus] ?? currentStatus}
        </div>
        {NOW_HINT[currentStatus] && <p className="text-[15px] leading-snug text-[var(--c-muted)]">{NOW_HINT[currentStatus]}</p>}
      </div>

      {main.length > 0 && (
        <div className="flex flex-col gap-2">
          {main.map((m) => (
            <button
              key={m.action_key}
              type="button"
              className={`btn ui-btn-lg w-full text-[17px] ${m.needs_reason ? "" : "btn-primary"}`}
              disabled={pending}
              onClick={() => press(m)}
              title={m.description}
            >
              {m.button_label}
            </button>
          ))}
        </div>
      )}

      {(endings.length > 0 || overrides.length > 0) && (
        <div className="flex gap-2">
          {overrides.length > 0 && (
            <details className="relative min-w-0 flex-1">
              <summary className="btn ui-btn-md w-full cursor-pointer list-none">Override ▾</summary>
              <div className="ui-card absolute left-0 right-0 z-20 mt-2 flex flex-col gap-1 !p-2 shadow-[var(--shadow-btn-primary)]">
                <p className="px-2 pt-1 text-[12px] text-[var(--c-faint)]">
                  The crew does these from their phones. Use only when they can&apos;t: it skips
                  their photos and hours.
                </p>
                {overrides.map((m) => (
                  <button
                    key={m.action_key}
                    type="button"
                    className="btn ui-btn-md w-full justify-start"
                    disabled={pending}
                    onClick={() => press(m)}
                  >
                    {m.button_label}
                  </button>
                ))}
              </div>
            </details>
          )}
          {endings.length > 0 && (
            <details className="relative min-w-0 flex-1">
              <summary className="btn btn-danger ui-btn-md w-full cursor-pointer list-none">End job ▾</summary>
              <div className="ui-card absolute left-0 right-0 z-20 mt-2 flex flex-col gap-1 !p-2 shadow-[var(--shadow-btn-primary)]">
                {endings.map((m) => (
                  <button
                    key={m.action_key}
                    type="button"
                    className="btn btn-danger ui-btn-md w-full justify-start"
                    disabled={pending}
                    onClick={() => press(m)}
                  >
                    {m.button_label}
                  </button>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {reasonFor && (
        <div className="flex flex-col gap-2">
          <label className="label" htmlFor="status-reason">
            Reason for {reasonFor.button_label}
          </label>
          <input
            id="status-reason"
            className="input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={pending}
              onClick={() => run(reasonFor)}
            >
              {pending ? "Saving…" : reasonFor.button_label}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setReasonFor(null);
                setReason("");
              }}
            >
              Back
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-[var(--c-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
