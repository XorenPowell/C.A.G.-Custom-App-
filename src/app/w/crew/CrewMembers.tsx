"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { phoneDisplay } from "@/lib/format";
import { addCrewMember, setCrewMemberActive } from "../actions";

export type CrewMember = { id: string; name: string; phone: string | null; active: boolean };

/** My crew's people: add one, or mark one as no longer with the crew. */
export default function CrewMembers({ members }: { members: CrewMember[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  function run(fn: () => Promise<{ error: string | null }>, after?: () => void) {
    start(async () => {
      setError(null);
      const res = await fn();
      if (res.error) {
        setError(res.error);
        return;
      }
      after?.();
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <ul className="card divide-y divide-[var(--color-line)]">
        {members.length === 0 && <li className="card-pad muted text-sm">Nobody on your crew list yet.</li>}
        {members.map((m) => (
          <li key={m.id} className={`card-pad flex items-center gap-3 text-sm ${m.active ? "" : "muted"}`}>
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{m.name}</div>
              {m.phone && <div className="text-xs">{phoneDisplay(m.phone)}</div>}
            </div>
            <button
              type="button"
              className="btn btn-sm"
              disabled={pending}
              onClick={() => run(() => setCrewMemberActive(m.id, !m.active))}
            >
              {m.active ? "No longer with us" : "Back on the crew"}
            </button>
          </li>
        ))}
      </ul>

      <div className="card card-pad space-y-2">
        <span className="label">Add a person</span>
        <input className="input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input
          className="input"
          type="tel"
          inputMode="tel"
          placeholder="Phone (optional)"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <button
          type="button"
          className="btn btn-primary w-full"
          disabled={pending || !name.trim()}
          onClick={() =>
            run(
              () => addCrewMember(name, phone),
              () => {
                setName("");
                setPhone("");
              },
            )
          }
        >
          Add to my crew
        </button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
