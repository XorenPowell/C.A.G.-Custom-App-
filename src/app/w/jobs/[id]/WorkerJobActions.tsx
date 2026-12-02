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

/**
 * The worker's buttons on a job they are crewing: On the way, Arrived,
 * photos, Complete, and Give back my seat before the job starts.
 */
export default function WorkerJobActions({
  jobId,
  status,
  done,
}: {
  jobId: string;
  status: string;
  /** Slides this worker has already pressed. */
  done: string[];
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [photoKind, setPhotoKind] = useState(done.includes("arrive") ? "after" : "before");
  const [note, setNote] = useState("");

  const started = ["On the way", "Working", "Pending balance", "Completed"].includes(status);
  const canGoOnline = ["Booked", "On the way", "Working"].includes(status) && !done.includes("online");
  const canArrive = done.includes("online") && !done.includes("arrive");
  const canComplete = done.includes("arrive") && !done.includes("complete");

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
        {canArrive && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => slide(jobId, "arrive"))}>
            Arrived
          </button>
        )}
        {canComplete && (
          <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => slide(jobId, "complete"))}>
            Complete
          </button>
        )}
      </div>

      {done.includes("online") && (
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
