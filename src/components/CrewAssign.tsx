"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useGlobalTransition } from "@/lib/useGlobalTransition";
import { assignWorker, removeWorker, sendToOpenBoard, setSeatCount, skipOffer, startOffers } from "@/app/actions/crew";
import DispatchPicker from "@/components/DispatchPicker";
import { dateLongDisplayNoYear, instantDisplay, isCrewEntity, timeDisplay } from "@/lib/format";
import type { EntityFull } from "@/lib/types";

export type CrewOffer = {
  id: string;
  entity_id: string;
  position: number;
  outcome: "waiting" | "offered" | "taken" | "timed_out" | "skipped";
  offered_at: string | null;
  expires_at: string | null;
  opened_at: string | null;
  held_at: string | null;
  hold_minutes: number | null;
};

export type CrewSeat = {
  id: string;
  entity_id: string | null;
  is_leader: boolean;
  /** How many of the job's seats it fills (a crew can fill several). */
  seat_count: number;
  /** For a crew: the people it named as coming. */
  coming: string[];
  /** When the worker said they are available (they pick it when they take the job). */
  available_date: string | null;
  available_from: string | null;
  available_to: string | null;
};

/** "Thu, Dec 3, 9:00 AM – 1:00 PM", or null when the seat has none (a hand pick). */
function availability(s: CrewSeat): string | null {
  if (!s.available_date) return null;
  const range = [s.available_from, s.available_to].filter(Boolean).map((t) => timeDisplay(t)).join(" – ");
  return `${dateLongDisplayNoYear(s.available_date)}${range ? `, ${range}` : ""}`;
}

/** What is happening with one offer, in plain words. */
function offerState(o: CrewOffer): string {
  if (o.outcome !== "offered") return OUTCOME_LABEL[o.outcome];
  if (o.held_at) return `Asked for ${o.hold_minutes} min to check their schedule`;
  if (o.opened_at) return "Opened it";
  return "Offered, not opened yet";
}

const OUTCOME_LABEL: Record<CrewOffer["outcome"], string> = {
  waiting: "Waiting",
  offered: "Offered now",
  taken: "Took it",
  timed_out: "Timed out",
  skipped: "Passed / withdrawn",
};

/** Hand pick works from Quote accepted until the job starts (assign_worker, migration 067). */
const HAND_PICK_STATUSES = ["Quote accepted", "Assigned", "Pending deposit", "Booked"];

/**
 * The one place to put workers on a job. One picker (filtered to workers
 * priced for the service, in the zone and free that day) feeds both ways in:
 * Add now (hand pick, straight into a seat) and the offer list (offered one
 * worker at a time). The open board is the last resort. Each seat's pay is
 * set in the ticket's "Crew pay" section. The database does the work
 * (migration 067); this only calls it.
 */
export default function CrewAssign({
  jobId,
  status,
  seatsNeeded,
  seats,
  queuedAt,
  pool,
  offers,
  entities,
  names,
  serviceCategoryId,
  zoneId,
  arrivalDates,
}: {
  jobId: string;
  status: string;
  seatsNeeded: number;
  /** Seats still on the job, in order. */
  seats: CrewSeat[];
  queuedAt: string | null;
  /** The saved offer list, in order. */
  pool: string[];
  /** Offers from the latest run, in order. */
  offers: CrewOffer[];
  entities: EntityFull[];
  names: Record<string, string>;
  serviceCategoryId: string | null;
  zoneId: string | null;
  arrivalDates: string[];
}) {
  const router = useRouter();
  const [pending, start] = useGlobalTransition();
  const [error, setError] = useState<string | null>(null);
  const [list, setList] = useState<string[]>(pool);
  const [picker, setPicker] = useState<"now" | "offer" | null>(null);

  const nameOf = (id: string | null) =>
    (id && entities.find((e) => e.id === id)?.entity_name) || "Removed entity";
  const canOffer = status === "Quote accepted";
  const canHandPick = HAND_PICK_STATUSES.includes(status);
  const offerOpen = offers.some((o) => o.outcome === "offered");
  const filled = seats.reduce((n, s) => n + s.seat_count, 0);
  const seatsFull = filled >= seatsNeeded;
  const entityOf = (id: string | null) => entities.find((e) => e.id === id);
  const onCrew = seats.map((s) => s.entity_id).filter(Boolean) as string[];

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

  function pick(entity: EntityFull) {
    const mode = picker;
    setPicker(null);
    if (mode === "offer") {
      setList((prev) => (prev.includes(entity.id) ? prev : [...prev, entity.id]));
      return;
    }
    run(async () => {
      const res = await assignWorker(jobId, entity.id);
      return { error: res.error };
    });
  }

  return (
    <div className="text-sm">
      <p className="mb-2">
        Seats filled: <strong>{filled} of {seatsNeeded}</strong>
        {queuedAt && status === "Quote accepted" && (
          <> · On the open board since {instantDisplay(queuedAt)}</>
        )}
      </p>

      {!canHandPick && (
        <p className="muted mb-2">
          Workers can be added once the quote is accepted (this job is {status}).
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {/* ---------- who is on the job ---------- */}
        <div>
          <span className="label">On the job</span>
          {seats.length === 0 && <p className="muted mb-2">Nobody yet.</p>}
          {seats.map((s) => (
            <div key={s.id} className="mb-1 flex items-center gap-2">
              <span className="flex-1">
                {s.entity_id ? (
                  <Link href={`/roster/${s.entity_id}`} className="link">
                    {nameOf(s.entity_id)}
                  </Link>
                ) : (
                  "Unassigned"
                )}
                {s.is_leader ? " (leader)" : ""}
                {s.seat_count > 1 ? ` · ${s.seat_count} seats` : ""}
                {availability(s) && <span className="muted block text-xs">Available {availability(s)}</span>}
                {s.coming.length > 0 && <span className="muted block text-xs">Coming: {s.coming.join(", ")}</span>}
              </span>
              {(() => {
                const e = entityOf(s.entity_id);
                if (!e || !isCrewEntity(e)) return null;
                // A crew can fill several seats; the most it can take is what is still open.
                const most = s.seat_count + (seatsNeeded - filled);
                return (
                  <select
                    className="select h-8 w-20 text-sm"
                    aria-label="Seats this crew fills"
                    value={s.seat_count}
                    disabled={pending}
                    onChange={(ev) => run(() => setSeatCount(jobId, s.id, Number(ev.target.value)))}
                  >
                    {Array.from({ length: most }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n} seat{n === 1 ? "" : "s"}
                      </option>
                    ))}
                  </select>
                );
              })()}
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={pending}
                onClick={() => run(() => removeWorker(jobId, s.id))}
              >
                Remove
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-sm btn-primary mt-1"
            disabled={pending || !canHandPick || seatsFull}
            title={seatsFull ? "Every seat is filled" : undefined}
            onClick={() => setPicker("now")}
          >
            + Add now
          </button>
        </div>

        {/* ---------- offer one by one, then the open board ---------- */}
        <div>
          <span className="label">Offer list (in order)</span>
          {list.length === 0 && <p className="muted mb-2">No one on the list.</p>}
          {list.map((id, i) => {
            const offer = offers.find((o) => o.entity_id === id);
            return (
              <div key={id} className="mb-1 flex items-center gap-1">
                <span className="flex-1">
                  {i + 1}. {nameOf(id)}
                  {offer && (
                    <span className={`ml-1 text-xs ${offer.outcome === "offered" ? "font-semibold" : "muted"}`}>
                      · {offerState(offer)}
                      {offer.outcome === "offered" && offer.expires_at && ` until ${instantDisplay(offer.expires_at)}`}
                    </span>
                  )}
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
                  ✕
                </button>
              </div>
            );
          })}
          <div className="mt-1 flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" onClick={() => setPicker("offer")}>
              + Add to list
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={pending || !canOffer || list.length === 0 || seatsFull}
              onClick={() => run(() => startOffers(jobId, list))}
            >
              {offers.length ? "Restart offers" : "Start offers"}
            </button>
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
              disabled={pending || !canOffer || !!queuedAt || seatsFull}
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

      {picker && (
        <DispatchPicker
          title={picker === "now" ? "Add now" : "Add to offer list"}
          entities={entities}
          serviceCategoryId={serviceCategoryId}
          zoneId={zoneId}
          arrivalDates={arrivalDates}
          alreadyPicked={picker === "now" ? onCrew : [...onCrew, ...list]}
          names={names}
          onPick={pick}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}
