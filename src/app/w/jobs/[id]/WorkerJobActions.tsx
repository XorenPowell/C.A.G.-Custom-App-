"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { instantDisplay } from "@/lib/format";
import { shrinkPhoto } from "@/lib/shrinkPhoto";
import { buttonClass } from "@/ui/Button";
import { arriveWithPhoto, giveBackSeat, slide, uploadMyPhotos } from "../../actions";
import SlideToConfirm from "@/ui/SlideToConfirm";

export type DoneSlide = { kind: string; stop_position: number | null; occurred_at: string };
export type MyPhoto = { kind: string; stop_position: number | null; taken_at: string };

/**
 * One step of the job, in order. "arrive" with photo is the arrival photo and
 * Arrived in one go; "after" is the photo of the finished work at a stop.
 */
type Step =
  | { kind: "online" }
  | { kind: "arrive"; stop: number | null; photo: boolean }
  | { kind: "after"; stop: number | null }
  | { kind: "leave"; stop: number }
  | { kind: "complete" };

/**
 * Flat pay, or no stops: On the way → Arrived (with the arrival photo) →
 * After photo → Complete.
 * Hourly with stops: On the way → Arrived at stop 1 (with the arrival photo)
 * → After photo at stop 1 → Left stop 1 → Arrived at stop 2 → After photo at
 * stop 2 → … → Complete. Only the first arrival needs a photo.
 */
function stepsFor(byStop: boolean, stopCount: number): Step[] {
  if (!byStop) {
    return [
      { kind: "online" },
      { kind: "arrive", stop: null, photo: true },
      { kind: "after", stop: null },
      { kind: "complete" },
    ];
  }
  const steps: Step[] = [{ kind: "online" }];
  for (let i = 0; i < stopCount; i++) {
    steps.push({ kind: "arrive", stop: i, photo: i === 0 });
    steps.push({ kind: "after", stop: i });
    if (i < stopCount - 1) steps.push({ kind: "leave", stop: i });
  }
  steps.push({ kind: "complete" });
  return steps;
}

/** When the step was done, or null if it is not done yet. */
function doneAt(step: Step, slides: DoneSlide[], photos: MyPhoto[], byStop: boolean): string | null {
  if (step.kind === "after") {
    const p = photos.find(
      (x) => x.kind === "after" && (!byStop || x.stop_position === step.stop),
    );
    return p?.taken_at ?? null;
  }
  const s = slides.find(
    (x) =>
      x.kind === step.kind &&
      (step.kind === "online" || step.kind === "complete" || !byStop || x.stop_position === step.stop),
  );
  return s?.occurred_at ?? null;
}

/**
 * The worker's job as one checklist: each step ticked with its time, and the
 * next step as the one big button. Photos are steps, not a form: the arrival
 * photo is taken with Arrived (it starts the job and the clock), and an After
 * photo is taken before leaving each stop and before Complete. Anything
 * else (damage, other) goes through "Add another photo".
 */
export default function WorkerJobActions({
  jobId,
  status,
  slides,
  photos,
  stops,
  byStop,
  focus = false,
}: {
  jobId: string;
  status: string;
  slides: DoneSlide[];
  photos: MyPhoto[];
  /** One label per stop, in order (index = job_stops.position). */
  stops: string[];
  /** Hourly with stops: Arrived and Left for each stop. */
  byStop: boolean;
  /** Job day: show only the next step, full screen. */
  focus?: boolean;
}) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [pending, start] = useTransition();
  const [extraStop, setExtraStop] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [givingBack, setGivingBack] = useState(false);
  const [extraOpen, setExtraOpen] = useState(false);

  const stopLabel = (i: number | null) => (i === null ? "" : (stops[i] ?? `Stop ${i + 1}`));
  const steps = stepsFor(byStop, stops.length);
  const nextIndex = steps.findIndex((s) => !doneAt(s, slides, photos, byStop));
  const next = nextIndex === -1 ? null : steps[nextIndex];

  const started = ["On the way", "Working", "Pending balance", "Completed"].includes(status);
  // Steps can be pressed once the job is booked.
  const canAct = ["Booked", "On the way", "Working"].includes(status);

  function label(step: Step): string {
    switch (step.kind) {
      case "online":
        return "On the way";
      case "arrive":
        return `${step.stop === null ? "Arrived" : `Arrived at ${stopLabel(step.stop)}`}${step.photo ? " + arrival photo" : ""}`;
      case "after":
        return step.stop === null ? "After photo of the finished work" : `After photo at ${stopLabel(step.stop)}`;
      case "leave":
        return `Left ${stopLabel(step.stop)}`;
      case "complete":
        return "Complete";
    }
  }

  function run(fn: () => Promise<{ error: string | null; message?: string }>) {
    start(async () => {
      setError(null);
      setMessage(null);
      let res: { error: string | null; message?: string };
      try {
        res = await fn();
      } catch {
        res = { error: "The upload did not go through. Check your signal and try again." };
      }
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.message) setMessage(res.message);
      router.refresh();
    });
  }

  /**
   * Takes the files straight from the picker the moment it closes, so there
   * is no second "Send" tap that can find the input empty. Each photo is
   * shrunk on the phone first.
   */
  function takeFiles(input: HTMLInputElement): File[] {
    const files = Array.from(input.files ?? []);
    input.value = "";
    return files;
  }

  async function formWith(files: File[], fields: Record<string, string>): Promise<FormData> {
    const fd = new FormData();
    for (const f of await Promise.all(files.map((f) => shrinkPhoto(f)))) fd.append("photos", f);
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);
    return fd;
  }

  /** The step's photo: uploads as soon as it is taken. */
  function sendStepPhoto(step: Step, input: HTMLInputElement) {
    const files = takeFiles(input);
    if (files.length === 0) return; // picker closed without a photo
    const fields: Record<string, string> = {};
    if ((step.kind === "arrive" || step.kind === "after") && step.stop !== null) {
      fields.stop_position = String(step.stop);
    }
    if (step.kind === "arrive") {
      run(async () => arriveWithPhoto(jobId, await formWith(files.slice(0, 1), fields)));
    } else if (step.kind === "after") {
      run(async () => uploadMyPhotos(jobId, await formWith(files, { ...fields, kind: "after" })));
    }
  }

  /** A damage or other photo: uploads as soon as it is taken. */
  function sendExtraPhoto(kind: "damage" | "other", input: HTMLInputElement) {
    const files = takeFiles(input);
    if (files.length === 0) return;
    const fields: Record<string, string> = { kind };
    if (extraStop !== "") fields.stop_position = extraStop;
    run(async () => uploadMyPhotos(jobId, await formWith(files, fields)));
  }

  function pressStep(step: Step) {
    if (step.kind === "online") run(() => slide(jobId, "online"));
    else if (step.kind === "arrive" && !step.photo) run(() => slide(jobId, "arrive", step.stop));
    else if (step.kind === "leave") run(() => slide(jobId, "leave", step.stop));
    else if (step.kind === "complete") run(() => slide(jobId, "complete"));
  }

  const needsPhoto = next && ((next.kind === "arrive" && next.photo) || next.kind === "after");

  if (focus) {
    const photoId = `step-photo-${nextIndex}`;
    const done = nextIndex === -1 ? steps.length : nextIndex;
    return (
      <div className="fixed inset-0 z-40 flex flex-col gap-4 bg-[var(--c-bg)] px-4 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-[calc(env(safe-area-inset-top)+8px)]">
        <div className="flex items-center justify-between">
          <Link href={`/w/jobs/${jobId}`} aria-label="Back to the job" className="flex size-11 items-center justify-center text-[28px] leading-none">
            ‹
          </Link>
          <p className="text-[15px] font-semibold text-[var(--c-muted)]">{next ? `Step ${nextIndex + 1} of ${steps.length}` : "All done"}</p>
          <span className="size-11" />
        </div>
        <div className="flex gap-1.5" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
          {steps.map((_, i) => (
            <span key={i} className={`h-[5px] flex-1 rounded-full ${i < done ? "bg-[var(--c-accent)]" : "bg-[var(--c-border)]"}`} />
          ))}
        </div>
        <motion.div
          key={nextIndex}
          className="flex min-h-0 flex-1 flex-col gap-4"
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: 48 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ type: "spring", stiffness: 420, damping: 38 }}
        >
          {next ? (
            <>
              <h1 className="font-heading text-[30px] font-extrabold leading-[1.15] tracking-[-0.45px]">{label(next)}</h1>
              {needsPhoto ? (
                <label
                  htmlFor={photoId}
                  className="flex min-h-[200px] flex-1 cursor-pointer flex-col items-center justify-center gap-2 rounded-[20px] border-2 border-dashed border-[var(--c-border)] bg-[var(--c-panel)] text-[15px] font-semibold text-[var(--c-muted)]"
                >
                  <span aria-hidden className="text-[44px] leading-none">📷</span>
                  {pending ? "Sending photo…" : "Tap to take a photo"}
                </label>
              ) : (
                <p className="text-[17px] text-[var(--c-muted)]">{stops[next.kind === "arrive" || next.kind === "leave" ? (next.stop ?? 0) : 0] ?? "Slide when you are ready."}</p>
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3">
              <motion.span
                aria-hidden
                initial={reduce ? false : { scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ type: "spring", stiffness: 500, damping: 14 }}
                className="flex size-20 items-center justify-center rounded-full bg-[var(--c-good)] text-[40px] text-white"
              >
                ✓
              </motion.span>
              <h1 className="font-heading text-[30px] font-extrabold">Job done</h1>
            </div>
          )}
        </motion.div>
        {error && <p role="alert" className="text-sm text-[var(--c-danger)]">{error}</p>}
        {next && canAct && (needsPhoto ? (
          <label
            htmlFor={photoId}
            aria-disabled={pending}
            className={`${buttonClass("primary", "lg")} w-full cursor-pointer ${pending ? "pointer-events-none opacity-60" : ""}`}
          >
            {next.kind === "arrive" ? "Take photo: I've arrived" : "Take After photo"}
            <input
              id={photoId}
              key={photoId}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={pending}
              onChange={(e) => sendStepPhoto(next, e.currentTarget)}
            />
          </label>
        ) : (
          <SlideToConfirm label={next.kind === "online" ? "Slide to start" : label(next)} disabled={pending} onConfirm={() => pressStep(next)} />
        ))}
        {!next && (
          <Link href={`/w/jobs/${jobId}`} className={`${buttonClass("primary", "lg")} w-full`}>
            Back to the job
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ol className="ui-card space-y-1 text-[15px]">
        {steps.map((s, i) => {
          const at = doneAt(s, slides, photos, byStop);
          return (
            <li
              key={i}
              className={`flex justify-between gap-3 border-b border-[var(--c-border)] py-2 last:border-0 ${
                i === nextIndex ? "font-semibold text-[var(--c-text)]" : at ? "text-[var(--c-text)]" : "text-[var(--c-muted)]"
              }`}
            >
              <span>
                {at ? "✓ " : i === nextIndex ? "→ " : "· "}
                {label(s)}
              </span>
              <span className="shrink-0">{at ? instantDisplay(at) : ""}</span>
            </li>
          );
        })}
      </ol>

      {next && canAct && (
        <Link href={`/w/jobs/${jobId}?day=1`} className={`${buttonClass("primary", "lg")} w-full`}>
          {nextIndex === 0 ? "Start job day" : "Continue job day"}
        </Link>
      )}

      {started && (
        <div>
          {!extraOpen ? (
            <button type="button" className="link min-h-11 text-[15px] font-semibold" onClick={() => setExtraOpen(true)}>
              Add another photo (damage, other)
            </button>
          ) : (
            <div className="card card-pad space-y-2">
              {byStop && (
                <select
                  className="select"
                  disabled={pending}
                  value={extraStop}
                  onChange={(e) => setExtraStop(e.target.value)}
                  aria-label="Which stop"
                >
                  <option value="">No stop</option>
                  {stops.map((l, i) => (
                    <option key={i} value={String(i)}>
                      {l}
                    </option>
                  ))}
                </select>
              )}
              <div className="grid grid-cols-2 gap-2">
                {(["damage", "other"] as const).map((kind) => (
                  <label
                    key={kind}
                    className={`${buttonClass("secondary", "md")} cursor-pointer ${pending ? "pointer-events-none opacity-60" : ""}`}
                  >
                    {pending ? "Sending…" : kind === "damage" ? "Damage photo" : "Other photo"}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      disabled={pending}
                      onChange={(e) => sendExtraPhoto(kind, e.currentTarget)}
                    />
                  </label>
                ))}
              </div>
              <p className="muted text-xs">Tap one, then take or pick the photo. It sends straight away.</p>
              <button type="button" className="btn btn-sm" onClick={() => setExtraOpen(false)}>
                Close
              </button>
            </div>
          )}
        </div>
      )}

      {/* A seat can be given back only until the job is booked. */}
      {["Quote accepted", "Assigned", "Pending deposit"].includes(status) && (
        <div>
          {!givingBack ? (
            <button type="button" className="link min-h-11 text-[15px] font-semibold" onClick={() => setGivingBack(true)}>
              Give back my seat
            </button>
          ) : (
            <div className="card card-pad space-y-2">
              <div className="field">
                <label className="label" htmlFor="w-give-back">Why (optional)</label>
                <input id="w-give-back" className="input" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn btn-danger btn-sm" disabled={pending} onClick={() => run(() => giveBackSeat(jobId, note))}>
                  Give back my seat
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setGivingBack(false)}>
                  Keep it
                </button>
              </div>
            </div>
          )}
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
