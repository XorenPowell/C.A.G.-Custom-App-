"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { resolveTimeChange } from "@/app/actions/job-status";

export type TimeAnswer = { entity_id: string; name: string; status: "pending" | "yes" | "no"; alt_time: string | null };

/** Staff view of a job waiting on its crew to confirm a new time. */
export default function TimeChangeCard({ jobId, answers }: { jobId: string; answers: TimeAnswer[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="ui-card flex flex-col gap-2 text-[15px]">
      <p className="font-heading text-[18px] font-bold text-[var(--c-text)]">New time, confirming crew</p>
      {answers.map((a) => (
        <div key={a.entity_id}>
          <strong>{a.name}</strong>:{" "}
          {a.status === "yes" ? "Works" : a.status === "no" ? `Can't make it. Suggests: ${a.alt_time ?? "no time given"}` : "Hasn't answered"}
        </div>
      ))}
      <p className="muted">
        If someone can&apos;t make it, change the time again (it asks everyone again) or take them off the job under Crew.
      </p>
      <div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              const res = await resolveTimeChange(jobId);
              if (res.error) setError(res.error);
              else router.refresh();
            })
          }
        >
          Carry on with the new time
        </button>
      </div>
      {error && (
        <p role="alert" className="text-[var(--c-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
