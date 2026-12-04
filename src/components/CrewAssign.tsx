"use client";

import Link from "next/link";
import Badge from "@/ui/Badge";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useGlobalTransition } from "@/lib/useGlobalTransition";
import { assignWorker, removeWorker, sendToOpenBoard, setSeatDetails, skipOffer, startOffers } from "@/app/actions/crew";
import DispatchPicker from "@/components/DispatchPicker";
import { dateLongDisplayNoYear, instantDisplay, timeDisplay } from "@/lib/format";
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
  is_point_of_contact: boolean;
  /** Minutes before arrival to be online; null = the default (15). */
  online_lead_minutes: number | null;
  /** What the seat is for, e.g. Driver or Helper. */
  role: string | null;
  /** When a crew put one of its people in the seat: their name. */
  member_name: string | null;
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
 * The one place to put workers on a job. The seats are planned on the ticket
 * (role and pay, in the Seats section). One picker (filtered to workers
 * priced for the service, in the zone and free that day) feeds both ways in:
 * Fill (hand pick into that seat) and the offer list (the ticket is offered
 * one worker at a time; the worker picks a seat). The open board is the last
 * resort. The database does the work (migrations 067, 078); this only calls it.
 */
export default function CrewAssign({
  jobId,
  status,
  seats,
  queuedAt,
  pool,
  offers,
  entities,
  names,
  serviceCategoryId,
  zoneId,
  arrivalDates,
  leadMin = 15,
}: {
  /** The be-online minimum the Local Admin set; a seat can be raised, never lowered. */
  leadMin?: number;
  jobId: string;
  status: string;
  /** Every seat on the job, open ones included, in order. */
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
  // "offer" adds to the offer list; a seat id hand picks into that seat.
  const [picker, setPicker] = useState<string | null>(null);
  // Taking a worker off asks why first; the worker is told.
  const [removing, setRemoving] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const nameOf = (id: string | null) =>
    (id && entities.find((e) => e.id === id)?.entity_name) || "Removed entity";
  const canOffer = status === "Quote accepted";
  const canHandPick = HAND_PICK_STATUSES.includes(status);
  const offerOpen = offers.some((o) => o.outcome === "offered");
  const filled = seats.filter((s) => s.entity_id).length;
  const seatsFull = filled >= seats.length;
  // A worker sits in one seat; a crew's people can sit in more, but the crew is hand picked once.
  const onCrew = [...new Set(seats.map((s) => s.entity_id).filter(Boolean) as string[])];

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
    if (!mode) return;
    run(async () => {
      const res = await assignWorker(jobId, entity.id, mode);
      return { error: res.error };
    });
  }

  return (
    <div className="text-[15px]">
      <p className="mb-2 text-[var(--c-muted)]">
        Seats filled: <strong>{filled} of {seats.length}</strong>
        {queuedAt && status === "Quote accepted" && (
          <> · On the open board since {instantDisplay(queuedAt)}</>
        )}
      </p>

      {!canHandPick && (
        <p className="muted mb-2">
          Workers can be added once the quote is accepted (this job is {status}).
        </p>
      )}

      <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
        {/* ---------- who is on the job ---------- */}
        <div className="flex flex-col">
          <span className="label">Seats</span>
          {seats.length === 0 && <p className="muted mb-2">No seats yet. Add them under Seats below.</p>}
          {seats.map((s, i) => (
            <div key={s.id} className="flex items-center gap-3 border-b border-[var(--c-border)] py-2.5 last:border-b-0">
              <span className="min-w-0 flex-1">
                <span className="block font-bold text-[var(--c-text)]">
                  {i + 1}. {s.role || "Seat"}
                </span>
                <span className="block text-[14px] text-[var(--c-muted)]">
                {s.entity_id ? (
                  <>
                    <Link href={`/roster/${s.entity_id}`} className="link">
                      {nameOf(s.entity_id)}
                    </Link>
                    {s.member_name ? ` (${s.member_name})` : ""}
                    {s.is_leader ? " (leader)" : ""}
                    {s.is_point_of_contact ? " (point of contact)" : ""}
                  </>
                ) : (
                  <span className="muted">Open</span>
                )}
                {availability(s) && <span className="muted block text-xs">Available {availability(s)}</span>}
                </span>
                {s.entity_id && !s.member_name && (
                  <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-[var(--c-text)]">
                    <label className="flex min-h-11 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={s.is_leader}
                        disabled={pending}
                        onChange={(e) =>
                          run(() => setSeatDetails(jobId, s.id, e.target.checked, s.is_point_of_contact, s.online_lead_minutes))
                        }
                      />
                      Crew leader
                    </label>
                    <label className="flex min-h-11 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={s.is_point_of_contact}
                        disabled={pending}
                        onChange={(e) =>
                          run(() => setSeatDetails(jobId, s.id, s.is_leader, e.target.checked, s.online_lead_minutes))
                        }
                      />
                      Point of contact
                    </label>
                    <label className="flex min-h-11 items-center gap-2">
                      Online
                      <input
                        type="number"
                        inputMode="numeric"
                        min={leadMin}
                        max={240}
                        className="input !w-16"
                        placeholder={String(leadMin)}
                        defaultValue={s.online_lead_minutes ?? ""}
                        disabled={pending}
                        aria-label="Minutes before arrival to be online"
                        onBlur={(e) => {
                          const v = e.target.value.trim() === "" ? null : Number(e.target.value);
                          if (v === s.online_lead_minutes) return;
                          run(() => setSeatDetails(jobId, s.id, s.is_leader, s.is_point_of_contact, v));
                        }}
                      />
                      min before
                    </label>
                  </span>
                )}
                {removing === s.id && (
                  <span className="mt-1 flex flex-col gap-2">
                    <label className="label !mb-0" htmlFor={`rm-${s.id}`}>
                      Why are they coming off? (they are told)
                    </label>
                    <input
                      id={`rm-${s.id}`}
                      className="input"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                    <span className="flex gap-2">
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        disabled={pending}
                        onClick={() => {
                          const r = reason;
                          setRemoving(null);
                          setReason("");
                          run(() => removeWorker(jobId, s.id, r));
                        }}
                      >
                        Take off
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => setRemoving(null)}>
                        Keep
                      </button>
                    </span>
                  </span>
                )}
              </span>
              {s.entity_id ? (
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={pending}
                  onClick={() => {
                    setReason("");
                    setRemoving(s.id);
                  }}
                >
                  Remove
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={pending || !canHandPick}
                  onClick={() => setPicker(s.id)}
                >
                  Fill
                </button>
              )}
            </div>
          ))}
        </div>

        {/* ---------- offer one by one, then the open board ---------- */}
        <div className="flex flex-col">
          <span className="label">Offer list (in order)</span>
          {list.length === 0 && <p className="muted mb-2">No one on the list.</p>}
          {list.map((id, i) => {
            const offer = offers.find((o) => o.entity_id === id);
            return (
              <div key={id} className="flex items-center gap-2 py-1.5">
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--c-raised)] text-[12px] font-semibold text-[var(--c-text)]"
                >
                  {(nameOf(id) || "?").charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 truncate font-medium text-[var(--c-text)]">
                  {i + 1}. {nameOf(id)}
                </span>
                {offer && (
                  <Badge tone={offer.outcome === "offered" ? "warn" : "neutral"}>
                    {offerState(offer)}
                    {offer.outcome === "offered" && offer.expires_at && ` · ${instantDisplay(offer.expires_at)}`}
                  </Badge>
                )}
                <button type="button" className="btn btn-sm !px-2" disabled={i === 0} onClick={() => move(i, -1)}>
                  ↑
                </button>
                <button
                  type="button"
                  className="btn btn-sm !px-2"
                  disabled={i === list.length - 1}
                  onClick={() => move(i, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-danger !px-2"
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
        <p role="alert" className="mt-2 text-[var(--c-danger)]">
          {error}
        </p>
      )}

      {picker && (
        <DispatchPicker
          title={picker === "offer" ? "Add to offer list" : `Fill seat: ${seats.find((x) => x.id === picker)?.role || "Seat"}`}
          entities={entities}
          serviceCategoryId={serviceCategoryId}
          zoneId={zoneId}
          arrivalDates={arrivalDates}
          alreadyPicked={picker === "offer" ? [...onCrew, ...list] : onCrew}
          names={names}
          onPick={pick}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}
