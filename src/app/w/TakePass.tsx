"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { dateLongDisplayNoYear, timeDisplay } from "@/lib/format";
import { expireOffer, holdOffer, openOffer, passOffer, takeJob } from "./actions";
import { seatLine, type ArrivalWindow, type OpenSeat } from "./worker-jobs";

function secondsLeft(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
}

function clock(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Take a seat, Pass, or Need time, on an offered or open-board job.
 * - An offer runs on a clock. Opening it (the job page, `opens`) starts the
 *   accept clock; at zero the offer passes to the next worker.
 * - Take asks "When are you available?": a day and a from/to time inside the
 *   customer's windows. A worker can't take a job without it.
 * - Need time (once per offer) asks for 1 to holdMax minutes; the dispatcher
 *   sees it.
 */
export default function TakePass({
  jobId,
  canPass,
  expiresAt = null,
  opens = false,
  opened = false,
  held = false,
  windows = [],
  holdDefault = 3,
  holdMax = 10,
  seats = [],
  feePercent = 0,
}: {
  jobId: string;
  canPass: boolean;
  /** The offer's clock. Null on the open board. */
  expiresAt?: string | null;
  /** This screen opens the offer (the job page). */
  opens?: boolean;
  opened?: boolean;
  held?: boolean;
  windows?: ArrivalWindow[];
  holdDefault?: number;
  holdMax?: number;
  /** The ticket's open seats: the worker takes one of them. */
  seats?: OpenSeat[];
  /** The transfer fee, so the pay shown is what the worker gets. */
  feePercent?: number;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [asking, setAsking] = useState<"take" | "hold" | null>(null);
  const [left, setLeft] = useState<number | null>(secondsLeft(expiresAt));
  const [windowIndex, setWindowIndex] = useState(0);
  const [from, setFrom] = useState(windows[0]?.start?.slice(0, 5) ?? "");
  const [to, setTo] = useState(windows[0]?.end?.slice(0, 5) ?? "");
  const [day, setDay] = useState(windows[0]?.date ?? "");
  const [minutes, setMinutes] = useState(holdDefault);
  const [seatId, setSeatId] = useState<string | null>(seats[0]?.id ?? null);
  const expiredSent = useRef(false);
  const openSent = useRef(false);

  // Opening the offer on its own page starts the accept clock.
  useEffect(() => {
    if (!opens || opened || openSent.current) return;
    openSent.current = true;
    openOffer(jobId).then((res) => {
      if (res.error) setError(res.error);
      else router.refresh();
    });
  }, [opens, opened, jobId, router]);

  // The countdown. At zero the offer is timed out and passes on.
  useEffect(() => {
    setLeft(secondsLeft(expiresAt));
    expiredSent.current = false;
    if (!expiresAt) return;
    const t = setInterval(() => {
      const s = secondsLeft(expiresAt);
      setLeft(s);
      if (s === 0 && !expiredSent.current) {
        expiredSent.current = true;
        clearInterval(t);
        expireOffer(jobId).then(() => router.refresh());
      }
    }, 1000);
    return () => clearInterval(t);
  }, [expiresAt, jobId, router]);

  function run(fn: () => Promise<{ error: string | null; message?: string }>) {
    start(async () => {
      setError(null);
      setMessage(null);
      const res = await fn();
      if (res.error) {
        setError(res.error);
        return;
      }
      setAsking(null);
      if (res.message) setMessage(res.message);
      router.refresh();
    });
  }

  function pickWindow(i: number) {
    setWindowIndex(i);
    setDay(windows[i]?.date ?? "");
    setFrom(windows[i]?.start?.slice(0, 5) ?? "");
    setTo(windows[i]?.end?.slice(0, 5) ?? "");
  }

  const w = windows[windowIndex];
  const expired = left === 0;

  return (
    <div className="mt-2 space-y-2">
      {left !== null && (
        <p className={`text-sm ${left <= 15 ? "font-semibold text-[var(--color-danger)]" : "muted"}`}>
          {expired
            ? "This offer has run out."
            : `${held ? "Your extra time" : opened ? "Time to take it" : "Time to open it"}: ${clock(left)}`}
        </p>
      )}

      {!expired && asking === null && (
        <div className="flex gap-2">
          <button type="button" className="btn btn-primary flex-1" disabled={pending} onClick={() => setAsking("take")}>
            Take
          </button>
          {canPass && !held && (
            <button type="button" className="btn flex-1" disabled={pending} onClick={() => setAsking("hold")}>
              Need time
            </button>
          )}
          {canPass && (
            <button type="button" className="btn flex-1" disabled={pending} onClick={() => run(() => passOffer(jobId))}>
              Pass
            </button>
          )}
        </div>
      )}

      {asking === "take" && (
        <div className="card card-pad space-y-2">
          <p className="font-semibold">When are you available?</p>
          {windows.length > 0 ? (
            <>
              <div className="field">
                <label className="label" htmlFor={`win-${jobId}`}>The customer&apos;s window</label>
                <select
                  id={`win-${jobId}`}
                  className="select"
                  value={windowIndex}
                  onChange={(e) => pickWindow(Number(e.target.value))}
                >
                  {windows.map((x, i) => (
                    <option key={i} value={i}>
                      {dateLongDisplayNoYear(x.date)}
                      {x.start ? `, ${timeDisplay(x.start)}` : ""}
                      {x.end ? ` – ${timeDisplay(x.end)}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <div className="field">
              <label className="label" htmlFor={`day-${jobId}`}>Day</label>
              <input id={`day-${jobId}`} type="date" className="input" value={day} onChange={(e) => setDay(e.target.value)} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div className="field">
              <label className="label" htmlFor={`from-${jobId}`}>From</label>
              <input
                id={`from-${jobId}`}
                type="time"
                className="input"
                value={from}
                min={w?.start?.slice(0, 5) ?? undefined}
                max={w?.end?.slice(0, 5) ?? undefined}
                onChange={(e) => setFrom(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor={`to-${jobId}`}>To</label>
              <input
                id={`to-${jobId}`}
                type="time"
                className="input"
                value={to}
                min={w?.start?.slice(0, 5) ?? undefined}
                max={w?.end?.slice(0, 5) ?? undefined}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
          </div>
          {seats.length > 0 && (
            <div className="field">
              <span className="label">Your seat</span>
              {seats.map((st) => (
                <label key={st.id} className="flex items-center gap-2 py-0.5 text-sm">
                  <input
                    type="radio"
                    name={`seat-${jobId}`}
                    className="size-4 accent-[var(--color-accent)]"
                    checked={seatId === st.id}
                    onChange={() => setSeatId(st.id)}
                  />
                  <span>
                    {st.role || "Seat"} · {seatLine(st, feePercent)}
                  </span>
                </label>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-primary flex-1"
              disabled={pending || !day || !from || !to}
              onClick={() => run(() => takeJob(jobId, seatId, day, from, to))}
            >
              {pending ? "Taking…" : "Take the job"}
            </button>
            <button type="button" className="btn" onClick={() => setAsking(null)}>
              Back
            </button>
          </div>
        </div>
      )}

      {asking === "hold" && (
        <div className="card card-pad space-y-2">
          <label className="label" htmlFor={`hold-${jobId}`}>How long do you need to check your schedule?</label>
          <select
            id={`hold-${jobId}`}
            className="select"
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
          >
            {Array.from({ length: holdMax }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                {m} min
              </option>
            ))}
          </select>
          <p className="muted text-xs">Once per offer. Your dispatcher sees that you asked.</p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-primary flex-1"
              disabled={pending}
              onClick={() => run(() => holdOffer(jobId, minutes))}
            >
              Hold it for {minutes} min
            </button>
            <button type="button" className="btn" onClick={() => setAsking(null)}>
              Back
            </button>
          </div>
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
