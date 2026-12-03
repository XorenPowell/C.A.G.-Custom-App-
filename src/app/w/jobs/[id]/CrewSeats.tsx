"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { fillSeatWithMember, unfillMemberSeat } from "../../actions";
import type { OpenSeat } from "../../worker-jobs";

/**
 * A crew leader on the job fills the ticket's other open seats with their own
 * people, and can take one back off before the job starts.
 */
export default function CrewSeats({
  jobId,
  canFill,
  openSeats,
  myCrewSeats,
  members,
}: {
  jobId: string;
  /** Seats can be filled while the job is still looking for crew. */
  canFill: boolean;
  openSeats: OpenSeat[];
  myCrewSeats: { id: string; role: string | null; member_id: string; member_name: string }[];
  members: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<Record<string, string>>({});

  const seated = new Set(myCrewSeats.map((s) => s.member_id));
  const free = members.filter((m) => !seated.has(m.id));

  function run(fn: () => Promise<{ error: string | null }>) {
    start(async () => {
      setError(null);
      const res = await fn();
      if (res.error) setError(res.error);
      else router.refresh();
    });
  }

  if (myCrewSeats.length === 0 && (!canFill || openSeats.length === 0)) return null;

  return (
    <div className="card card-pad space-y-2 text-sm">
      <span className="label">Your crew on this job</span>
      {myCrewSeats.map((s) => (
        <div key={s.id} className="flex items-center gap-2">
          <span className="flex-1">
            {s.role || "Seat"} · {s.member_name}
          </span>
          {canFill && (
            <button type="button" className="btn btn-sm" disabled={pending} onClick={() => run(() => unfillMemberSeat(jobId, s.id))}>
              Take off
            </button>
          )}
        </div>
      ))}
      {canFill &&
        openSeats.map((s) => (
          <div key={s.id} className="flex items-center gap-2">
            <span className="w-24 shrink-0">{s.role || "Seat"}</span>
            <select
              className="select h-9 flex-1"
              value={choice[s.id] ?? ""}
              disabled={pending || free.length === 0}
              onChange={(e) => setChoice({ ...choice, [s.id]: e.target.value })}
              aria-label={`Who fills the ${s.role || "open"} seat`}
            >
              <option value="">{free.length ? "Pick someone…" : "Add people on My crew"}</option>
              {free.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-sm"
              disabled={pending || !choice[s.id]}
              onClick={() => run(() => fillSeatWithMember(jobId, s.id, choice[s.id]))}
            >
              Fill
            </button>
          </div>
        ))}
      {error && (
        <p role="alert" className="text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
