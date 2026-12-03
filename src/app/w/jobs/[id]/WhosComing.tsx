"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setWhosComing } from "../../actions";

/** A crew on a job names which of its people are coming, up to the seats it fills. */
export default function WhosComing({
  jobId,
  seatId,
  seats,
  members,
  chosen,
}: {
  jobId: string;
  seatId: string;
  seats: number;
  members: { id: string; name: string }[];
  chosen: string[];
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>(chosen);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function toggle(id: string) {
    setMessage(null);
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < seats ? [...p, id] : p));
  }

  return (
    <div className="card card-pad space-y-2 text-sm">
      <span className="label">
        Who&apos;s coming ({picked.length} of {seats})
      </span>
      {members.length === 0 && <p className="muted">Add your people on My crew first.</p>}
      {members.map((m) => (
        <label key={m.id} className="flex items-center gap-2">
          <input
            type="checkbox"
            className="size-4 accent-[var(--color-accent)]"
            checked={picked.includes(m.id)}
            disabled={pending || (!picked.includes(m.id) && picked.length >= seats)}
            onChange={() => toggle(m.id)}
          />
          {m.name}
        </label>
      ))}
      <button
        type="button"
        className="btn btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await setWhosComing(jobId, seatId, picked);
            if (res.error) setError(res.error);
            else {
              setMessage(res.message ?? "Saved.");
              router.refresh();
            }
          })
        }
      >
        Save who&apos;s coming
      </button>
      {message && <p>{message}</p>}
      {error && (
        <p role="alert" className="text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
