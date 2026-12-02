"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { giveBackSeat, slide, uploadMyPhotos } from "../../actions";

const PHOTO_KINDS: [string, string][] = [
  ["before", "Before"],
  ["after", "After (finished work)"],
  ["stop", "Stop"],
  ["damage", "Damage"],
  ["other", "Other"],
];

export type DoneSlide = { kind: string; stop_position: number | null };

/** The next step for this worker: which button to show. */
type Next =
  | { kind: "online" }
  | { kind: "arrive"; stop: number | null }
  | { kind: "leave"; stop: number }
  | { kind: "complete" }
  | { kind: "done" };

/**
 * Flat pay, or no stops: On the way → Arrived → Complete.
 * Hourly with stops: On the way → Arrived at stop 1 → Left stop 1 → … →
 * Arrived at the last stop → Complete.
 */
function nextStep(done: DoneSlide[], byStop: boolean, stopCount: number): Next {
  const has = (kind: string, stop: number | null = null) =>
    done.some((s) => s.kind === kind && (stop === null || s.stop_position === stop));
  if (has("complete")) return { kind: "done" };
  if (!has("online")) return { kind: "online" };
  if (!byStop) return has("arrive") ? { kind: "complete" } : { kind: "arrive", stop: null };
  for (let i = 0; i < stopCount; i++) {
    if (!has("arrive", i)) return { kind: "arrive", stop: i };
    if (i < stopCount - 1 && !has("leave", i)) return { kind: "leave", stop: i };
  }
  return { kind: "complete" };
}

/**
 * The worker's buttons on a job they are crewing: the next step, photos
 * (tagged to a stop on an hourly job with stops), and Give back my seat
 * before the job starts.
 */
export default function WorkerJobActions({
  jobId,
  status,
  done,
  stops,
  byStop,
}: {
  jobId: string;
  status: string;
  /** Slides this worker has already pressed. */
  done: DoneSlide[];
  /** One label per stop, in order (index = job_stops.position). */
  stops: string[];
  /** Hourly with stops: Arrived and Left for each stop. */
  byStop: boolean;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const next = nextStep(done, byStop, stops.length);
  const arrivedAny = done.some((s) => s.kind === "arrive");
  const [photoKind, setPhotoKind] = useState(arrivedAny ? "after" : "before");
  // The stop the worker is at, or last left: the default tag for a photo.
  const atStop = Math.max(0, ...done.filter((s) => s.kind === "arrive" && s.stop_position !== null).map((s) => s.stop_position as number));
  const [photoStop, setPhotoStop] = useState(String(atStop));

  const started = ["On the way", "Working", "Pending balance", "Completed"].includes(status);
  const canGoOnline = next.kind === "online" && ["Booked", "On the way", "Working"].includes(status);
  const stopLabel = (i: number) => stops[i] ?? `Stop ${i + 1}`;

  function run(fn: () => Promise<{ error: string | null; message?: string }>) {
    start(async () => {
      setError(null);
      setMessage(null);
      const res = await fn();
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.message) setMessage(res.message);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-2">
        {canGoOnline && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => slide(jobId, "online"))}>
            On the way
          </button>
        )}
        {next.kind === "arrive" && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => slide(jobId, "arrive", next.stop))}>
            {next.stop === null ? "Arrived" : `Arrived at ${stopLabel(next.stop)}`}
          </button>
        )}
        {next.kind === "leave" && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => slide(jobId, "leave", next.stop))}>
            Left {stopLabel(next.stop)}
          </button>
        )}
        {next.kind === "complete" && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => slide(jobId, "complete"))}>
            Complete
          </button>
        )}
      </div>

      {done.some((s) => s.kind === "online") && (
        <form
          className="card card-pad space-y-2"
          action={(fd) => {
            if (!fileRef.current?.files?.length) {
              setError("Choose at least one photo.");
              return;
            }
            run(async () => {
              const res = await uploadMyPhotos(jobId, fd);
              if (!res.error && fileRef.current) fileRef.current.value = "";
              return res;
            });
          }}
        >
          <div className="field">
            <label className="label" htmlFor="w-photos">Photos</label>
            <input id="w-photos" ref={fileRef} name="photos" type="file" accept="image/*" multiple className="text-sm" disabled={pending} />
          </div>
          <div className="field">
            <label className="label" htmlFor="w-photo-kind">Type</label>
            <select id="w-photo-kind" name="kind" className="select" value={photoKind} onChange={(e) => setPhotoKind(e.target.value)} disabled={pending}>
              {PHOTO_KINDS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          {byStop && (
            <div className="field">
              <label className="label" htmlFor="w-photo-stop">Stop</label>
              <select id="w-photo-stop" name="stop_position" className="select" value={photoStop} onChange={(e) => setPhotoStop(e.target.value)} disabled={pending}>
                {stops.map((label, i) => (
                  <option key={i} value={String(i)}>{label}</option>
                ))}
              </select>
            </div>
          )}
          <button type="submit" className="btn w-full" disabled={pending}>Upload</button>
        </form>
      )}

      {!started && (
        <div className="card card-pad space-y-2">
          <div className="field">
            <label className="label" htmlFor="w-give-back">Why (optional)</label>
            <input id="w-give-back" className="input" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button type="button" className="btn btn-danger w-full" disabled={pending} onClick={() => run(() => giveBackSeat(jobId, note))}>
            Give back my seat
          </button>
        </div>
      )}

      {message && <p className="text-sm">{message}</p>}
      {error && (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
