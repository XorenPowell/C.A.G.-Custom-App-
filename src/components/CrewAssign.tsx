"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useGlobalTransition } from "@/lib/useGlobalTransition";
import { sendToOpenBoard, skipOffer, startOffers } from "@/app/actions/crew";
import { instantDisplay } from "@/lib/format";

export type CrewOffer = {
  id: string;
  entity_id: string;
  position: number;
  outcome: "waiting" | "offered" | "taken" | "timed_out" | "skipped";
  offered_at: string | null;
  expires_at: string | null;
};

const OUTCOME_LABEL: Record<CrewOffer["outcome"], string> = {
  waiting: "Waiting",
  offered: "Offered now",
  taken: "Took it",
  timed_out: "Timed out",
  skipped: "Passed / withdrawn",
};

/**
 * Assigning crew, besides hand pick (+ Add worker in Workers): offer the job
 * one worker at a time from an ordered list, or put it on the open board.
 * The database does the work (migration 067); this only calls it.
 */
export default function CrewAssign({
  jobId,
  status,
  seatsNeeded,
  seatsTaken,
  queuedAt,
  pool,
  offers,
  workers,
}: {
  jobId: string;
  status: string;
  seatsNeeded: number;
  seatsTaken: number;
  queuedAt: string | null;
  /** The saved offer list, in order. */
  pool: string[];
  /** Offers from the latest run, in order. */
  offers: CrewOffer[];
  workers: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, start] = useGlobalTransition();
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<string[]>(pool);
  const [pick, setPick] = useState("");

  const nameOf = (id: string) => workers.find((w) => w.id === id)?.name ?? "Removed entity";
  const canAssign = status === "Quote accepted";
  const offerOpen = offers.some((o) => o.outcome === "offered");

  function run(fn: () => Promise<{ error: string | null }>) {
    start(async () => {
      setError(null);
      const res = await fn();
      if (res.error) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  }

  function move(index: number, by: number) {
    setList((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(index + by, 0, item);
      return next;
    });
  }

  return (
    <div className="text-sm">
      <p className="mb-2">
        Seats filled: <strong>{seatsTaken} of {seatsNeeded}</strong>
        {queuedAt && status === "Quote accepted" && (
          <> · On the open board since {instantDisplay(queuedAt)}</>
        )}
      </p>

      {!canAssign && (
        <p className="muted mb-2">
          Offers and the open board work once the job is Quote accepted (it is {status}).
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {/* ---------- offer one by one ---------- */}
        <div>
          <span className="label">Offer list (in order)</span>
          {list.map((id, i) => (
            <div key={id} className="mb-1 flex items-center gap-1">
              <span className="flex-1">
                {i + 1}. {nameOf(id)}
              </span>
              <button type="button" className="btn btn-sm" disabled={i === 0} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={i === list.length - 1}
                onClick={() => move(i, 1)}
              >
                ↓
              </button>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => setList((prev) => prev.filter((x) => x !== id))}
              >
                Remove
              </button>
            </div>
          ))}
          <div className="mb-2 flex gap-1">
            <select className="select" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Add a worker…</option>
              {workers
                .filter((w) => !list.includes(w.id))
                .map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
            </select>
            <button
              type="button"
              className="btn btn-sm shrink-0"
              disabled={!pick}
              onClick={() => {
                setList((prev) => [...prev, pick]);
                setPick("");
              }}
            >
              Add
            </button>
          </div>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={pending || !canAssign || list.length === 0}
            onClick={() => run(() => startOffers(jobId, list))}
          >
            {offers.length ? "Restart offers" : "Start offers"}
          </button>
        </div>

        {/* ---------- offers so far, and the open board ---------- */}
        <div>
          {offers.length > 0 && (
            <>
            <span className="label">Offers</span>
            <ol className="mb-2 space-y-1">
              {offers.map((o) => (
                <li key={o.id} className="flex justify-between gap-2">
                  <span>{nameOf(o.entity_id)}</span>
                  <span className={o.outcome === "offered" ? "font-semibold" : "muted"}>
                    {OUTCOME_LABEL[o.outcome]}
                    {o.outcome === "offered" && o.expires_at && ` · until ${instantDisplay(o.expires_at)}`}
                  </span>
                </li>
              ))}
            </ol>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-sm"
              disabled={pending || !offerOpen}
              onClick={() => run(() => skipOffer(jobId))}
            >
              Skip to next
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={pending || !canAssign || !!queuedAt}
              onClick={() => run(() => sendToOpenBoard(jobId))}
            >
              Send to open board
            </button>
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
