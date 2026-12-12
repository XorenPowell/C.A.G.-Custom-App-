"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { dateLongDisplayNoYear, timeDisplay } from "@/lib/format";
import { expireOffer, holdOffer, openOffer, passOffer, takeJob } from "./actions";
import { seatLine, type ArrivalWindow, type OpenSeat } from "./worker-jobs";
import Button from "@/ui/Button";
import ActionBar from "@/ui/ActionBar";
import Card from "@/ui/Card";
import SoftAlert from "@/ui/SoftAlert";
import BottomSheet from "@/ui/BottomSheet";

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
  summary,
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
  /** What the offer sheet shows at a glance. */
  summary?: { pay: string | null; when: string | null; where: string | null; crew: string; job: string };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [clash, setClash] = useState<string | null>(null);
  const [asking, setAsking] = useState<"take" | "hold" | null>(null);
  const [left, setLeft] = useState<number | null>(secondsLeft(expiresAt));
  const [windowIndex, setWindowIndex] = useState(0);
  const [from, setFrom] = useState(windows[0]?.start?.slice(0, 5) ?? "");
  const [to, setTo] = useState(windows[0]?.end?.slice(0, 5) ?? "");
  const [day, setDay] = useState(windows[0]?.date ?? "");
  const [minutes, setMinutes] = useState(holdDefault);
  const [seatId, setSeatId] = useState<string | null>(seats[0]?.id ?? null);
  const expiredSent = useRef(false);
  // The offer's full length is not stored, so the bar runs from the longest time seen.
  const total = useRef(0);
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
        // A double-booking is a soft alert, not a red error.
        if (res.error.startsWith("Double-booked")) setClash(res.error.replace(/^Double-booked:\s*/, ""));
        else setError(res.error);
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

  if (left !== null) total.current = Math.max(total.current, left);
  const w = windows[windowIndex];
  const expired = left === 0;
  const seatCard = seats.length > 0 && !expired;
  const countdown =
    left !== null
      ? `${held ? "Your extra time" : opened ? "Time to take it" : "Time to open it"}`
      : null;

  const body = (
    <div className="space-y-4">
      {left !== null && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <p className="font-heading text-[22px] font-extrabold">{expired ? "Offer ran out" : "New offer"}</p>
            {!expired && (
              <span className={`font-heading text-[17px] font-bold tabular-nums ${left <= 15 ? "text-[var(--c-danger)]" : "text-[var(--c-accent)]"}`}>
                {clock(left)}
              </span>
            )}
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-[var(--c-border)]">
            <div
              className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${left <= 15 ? "bg-[var(--c-danger)]" : "bg-[var(--c-accent)]"}`}
              style={{ width: `${total.current ? (left / total.current) * 100 : 0}%` }}
            />
          </div>
        </div>
      )}

      {summary && !expired && (
        <div className="flex flex-col gap-3">
          <p className="flex items-baseline gap-2">
            <span className="font-heading text-[32px] font-extrabold leading-none">{summary.pay ?? "Pay on the job page"}</span>
            <span className="text-[13px] text-[var(--c-muted)]">{countdown}</span>
          </p>
          <dl className="grid grid-cols-3 gap-3 text-[15px]">
            {([["When", summary.when], ["Where", summary.where], ["Crew", summary.crew]] as const).map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-[12px] text-[var(--c-muted)]">{k}</dt>
                <dd className="font-semibold">{v ?? "-"}</dd>
              </div>
            ))}
          </dl>
          <div>
            <p className="text-[12px] text-[var(--c-muted)]">Job</p>
            <p className="text-[15px] font-semibold">{summary.job}</p>
          </div>
        </div>
      )}

      {seatCard && (
        <Card className="flex flex-col gap-3">
          <p className="font-heading text-[20px] font-bold tracking-[-0.3px] text-[var(--c-text)]">Pick a seat</p>
          {seats.map((st) => {
            const on = seatId === st.id;
            return (
              <label
                key={st.id}
                className={`flex cursor-pointer items-center gap-3 rounded-[var(--r-input)] border-2 p-3.5 ${
                  on ? "border-[var(--c-accent)]" : "border-[var(--c-border)]"
                }`}
              >
                <input
                  type="radio"
                  name={`seat-${jobId}`}
                  className="peer sr-only"
                  checked={on}
                  onChange={() => setSeatId(st.id)}
                />
                <span
                  aria-hidden
                  className={`flex size-[22px] shrink-0 items-center justify-center rounded-full border-2 ${
                    on ? "border-[var(--c-accent)]" : "border-[var(--c-border)]"
                  }`}
                >
                  {on && <span className="size-2.5 rounded-full bg-[var(--c-accent)]" />}
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[15px] font-semibold text-[var(--c-text)]">{st.role || "Seat"}</span>
                  <span className="text-[13px] text-[var(--c-muted)]">{seatLine(st, feePercent)}</span>
                </span>
              </label>
            );
          })}
        </Card>
      )}

      {!expired && asking === "take" && (
        <Card className="flex flex-col gap-3">
          <p className="font-semibold">When are you available?</p>
          {windows.length > 0 ? (
            <div className="field !mb-0">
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
          ) : (
            <div className="field !mb-0">
              <label className="label" htmlFor={`day-${jobId}`}>Day</label>
              <input id={`day-${jobId}`} type="date" className="input" value={day} onChange={(e) => setDay(e.target.value)} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div className="field !mb-0">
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
            <div className="field !mb-0">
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
          <div className="flex gap-2">
            <Button
              variant="primary"
              size="md"
              className="flex-1"
              disabled={pending || !day || !from || !to}
              onClick={() => run(() => takeJob(jobId, seatId, day, from, to))}
            >
              {pending ? "Taking…" : "Take the job"}
            </Button>
            <Button onClick={() => setAsking(null)}>Back</Button>
          </div>
        </Card>
      )}

      {!expired && asking === "hold" && (
        <Card className="flex flex-col gap-3">
          <label className="label !mb-0" htmlFor={`hold-${jobId}`}>How long do you need to check your schedule?</label>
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
          <p className="text-[12px] text-[var(--c-faint)]">Once per offer. Your dispatcher sees that you asked.</p>
          <div className="flex gap-2">
            <Button
              variant="primary"
              size="md"
              className="flex-1"
              disabled={pending}
              onClick={() => run(() => holdOffer(jobId, minutes))}
            >
              Hold it for {minutes} min
            </Button>
            <Button onClick={() => setAsking(null)}>Back</Button>
          </div>
        </Card>
      )}

      {message && <p className="text-sm text-[var(--c-text)]">{message}</p>}
      {error && (
        <p role="alert" className="text-sm text-[var(--c-danger)]">
          {error}
        </p>
      )}

      {!expired && asking === null && (canPass ? (
        <div className="flex flex-col gap-1">
          <Button variant="primary" size="lg" className="w-full" disabled={pending} onClick={() => setAsking("take")}>
            Accept
          </Button>
          <div className="flex justify-center gap-6">
            <button type="button" className="min-h-11 text-[15px] font-semibold text-[var(--c-muted)]" disabled={pending} onClick={() => run(() => passOffer(jobId))}>
              Decline
            </button>
            {!held && (
              <button type="button" className="min-h-11 text-[15px] font-semibold text-[var(--c-muted)]" disabled={pending} onClick={() => setAsking("hold")}>
                Need time
              </button>
            )}
          </div>
        </div>
      ) : (
        <ActionBar className="sticky bottom-0">
          <Button variant="primary" size="lg" className="min-w-0 flex-1" disabled={pending} onClick={() => setAsking("take")}>
            Take
          </Button>
        </ActionBar>
      ))}
    </div>
  );

  return (
    <>
    <SoftAlert
      open={clash !== null}
      title="You're already booked then"
      message={clash ?? ""}
      actionLabel="See my jobs"
      actionHref="/w"
      onClose={() => setClash(null)}
    />
      {canPass ? (
        <BottomSheet dark peek={84} label="New offer">
          {body}
        </BottomSheet>
      ) : (
        body
      )}
    </>
  );
}
