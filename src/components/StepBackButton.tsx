"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { stepBackJob } from "@/app/actions/job-status";

/**
 * Local Admin: "Move back to …" for a mistake, such as a worker sliding On the
 * way a day early. Asks for a reason, then the database moves the job back and
 * clears the crew's matching slide.
 */
export default function StepBackButton({ jobId, to }: { jobId: string; to: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return (
      <button type="button" className="link min-h-11 self-start text-[14px] font-semibold" onClick={() => setOpen(true)}>
        ↶ Move back to {to}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[var(--c-border)] bg-white p-3">
      <label className="label !mb-0" htmlFor="step-back-reason">
        Why is it moving back to {to}?
      </label>
      <input
        id="step-back-reason"
        className="input"
        value={reason}
        placeholder="e.g. slid On the way by mistake"
        onChange={(e) => setReason(e.target.value)}
      />
      <p className="text-[12.5px] text-[var(--c-muted)]">The crew is told, and their matching step is cleared so they can do it again.</p>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const res = await stepBackJob(jobId, reason);
              if (res.error) {
                setError(res.error);
                return;
              }
              setOpen(false);
              setReason("");
              router.refresh();
            })
          }
        >
          {pending ? "Moving…" : `Move back to ${to}`}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-[var(--c-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
