"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setJobStatus } from "@/app/actions/job-status";
import type { StatusMove } from "@/lib/job-statuses";

/**
 * The job's status, and every action the dispatcher can take from it. The
 * list of actions comes from the database; the database checks each one again.
 */
export default function JobStatusActions({
  jobId,
  currentStatus,
  currentIsClosed,
  moves,
  labelFor,
}: {
  jobId: string;
  currentStatus: string;
  currentIsClosed: boolean;
  moves: StatusMove[];
  labelFor: Record<string, string>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  // A move onto the status the job already has (Archive on an archived job) is not offered.
  const available = moves.filter(
    (m) =>
      m.to_status !== currentStatus &&
      (m.from_status === currentStatus ||
        m.from_status === "@" ||
        (m.from_status === "*" && !currentIsClosed)),
  );

  function run(actionKey: string, needsReason: boolean) {
    if (needsReason && reason.trim() === "") {
      setError("Give a reason first.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await setJobStatus(jobId, actionKey, needsReason ? reason : "");
      if (result.error) {
        setError(result.error);
        return;
      }
      setReasonFor(null);
      setReason("");
      router.refresh();
    });
  }

  return (
    <div className="card card-pad mb-3">
      <div className="mb-2 text-sm">
        Status: <span className="font-semibold">{labelFor[currentStatus] ?? currentStatus}</span>
      </div>

      {available.length === 0 ? (
        <p className="muted text-sm">No status changes are open for this job.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {available.map((m) =>
            m.needs_reason ? (
              <button
                key={m.action_key}
                type="button"
                className="btn btn-sm"
                disabled={pending}
                onClick={() => setReasonFor(m.action_key)}
                title={m.button_label}
              >
                {m.button_label}
              </button>
            ) : (
              <button
                key={m.action_key}
                type="button"
                className="btn btn-sm btn-primary"
                disabled={pending}
                onClick={() => run(m.action_key, false)}
                title={m.button_label}
              >
                {m.button_label}
              </button>
            ),
          )}
        </div>
      )}

      {reasonFor && (
        <div className="mt-3 space-y-2">
          <label className="label" htmlFor="status-reason">
            Reason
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
              onClick={() => run(reasonFor, true)}
            >
              {pending ? "Saving…" : "Save"}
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
        <p role="alert" className="mt-2 text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
