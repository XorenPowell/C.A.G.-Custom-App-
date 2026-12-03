"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { instantDisplay } from "@/lib/format";
import { arriveWithPhoto, giveBackSeat, slide, uploadMyPhotos } from "../../actions";
import SlideToConfirm from "@/ui/SlideToConfirm";
import Button from "@/ui/Button";
import Card from "@/ui/Card";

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
}: {
  jobId: string;
  status: string;
  slides: DoneSlide[];
  photos: MyPhoto[];
  /** One label per stop, in order (index = job_stops.position). */
  stops: string[];
  /** Hourly with stops: Arrived and Left for each stop. */
  byStop: boolean;
}) {
  const router = useRouter();
  const stepFile = useRef<HTMLInputElement>(null);
  const extraFile = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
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
      const res = await fn();
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.message) setMessage(res.message);
      if (stepFile.current) stepFile.current.value = "";
      if (extraFile.current) extraFile.current.value = "";
      router.refresh();
    });
  }

  /** The step's photo, from the camera or the phone's photos. */
  function sendStepPhoto(step: Step) {
    const files = stepFile.current?.files;
    if (!files?.length) {
      setError("Take or choose a photo first.");
      return;
    }
    const fd = new FormData();
    for (const f of Array.from(files)) fd.append("photos", f);
    if (step.kind === "arrive") {
      if (step.stop !== null) fd.set("stop_position", String(step.stop));
      run(() => arriveWithPhoto(jobId, fd));
    } else if (step.kind === "after") {
      fd.set("kind", "after");
      if (step.stop !== null) fd.set("stop_position", String(step.stop));
      run(() => uploadMyPhotos(jobId, fd));
    }
  }

  function pressStep(step: Step) {
    if (step.kind === "online") run(() => slide(jobId, "online"));
    else if (step.kind === "arrive" && !step.photo) run(() => slide(jobId, "arrive", step.stop));
    else if (step.kind === "leave") run(() => slide(jobId, "leave", step.stop));
    else if (step.kind === "complete") run(() => slide(jobId, "complete"));
  }

  const needsPhoto = next && ((next.kind === "arrive" && next.photo) || next.kind === "after");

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
        <Card className="flex flex-col gap-3">
          {needsPhoto ? (
            <>
              <label className="label !mb-0" htmlFor="w-step-photo">
                {label(next)}
              </label>
              <input
                id="w-step-photo"
                ref={stepFile}
                type="file"
                accept="image/*"
                capture="environment"
                multiple={next.kind === "after"}
                className="text-sm"
                disabled={pending}
              />
              {next.kind === "arrive" && (
                <p className="muted text-xs">
                  Take it when you are at the address. It starts the job and your clock.
                </p>
              )}
              <Button variant="primary" size="lg" className="w-full" disabled={pending} onClick={() => sendStepPhoto(next)}>
                {pending ? "Sending…" : next.kind === "arrive" ? "Send photo: I've arrived" : "Send After photo"}
              </Button>
            </>
          ) : (
            <SlideToConfirm label={next.kind === "online" ? "Slide to start" : label(next)} disabled={pending} onConfirm={() => pressStep(next)} />
          )}
        </Card>
      )}

      {started && (
        <div>
          {!extraOpen ? (
            <button type="button" className="link min-h-11 text-[15px] font-semibold" onClick={() => setExtraOpen(true)}>
              Add another photo (damage, other)
            </button>
          ) : (
            <form
              className="card card-pad space-y-2"
              action={(fd) => {
                if (!extraFile.current?.files?.length) {
                  setError("Choose at least one photo.");
                  return;
                }
                run(() => uploadMyPhotos(jobId, fd));
              }}
            >
              <input ref={extraFile} name="photos" type="file" accept="image/*" multiple className="text-sm" disabled={pending} />
              <select name="kind" className="select" defaultValue="damage" disabled={pending}>
                <option value="damage">Damage</option>
                <option value="other">Other</option>
              </select>
              {byStop && (
                <select name="stop_position" className="select" disabled={pending} defaultValue="">
                  <option value="">No stop</option>
                  {stops.map((l, i) => (
                    <option key={i} value={String(i)}>
                      {l}
                    </option>
                  ))}
                </select>
              )}
              <div className="flex gap-2">
                <button type="submit" className="btn btn-sm" disabled={pending}>
                  Upload
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setExtraOpen(false)}>
                  Close
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {!started && (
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
