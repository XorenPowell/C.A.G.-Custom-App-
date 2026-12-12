import type { ReactNode } from "react";

/**
 * The job ticket's shape (design/mockup/dispatcher-ticket.html): the big facts
 * on top, then the job's stages as one spine. Finished stages are one-line
 * receipts, later stages say what comes next, and the current stage opens
 * into the Now workspace that holds every tool for it.
 */

export const PHASES = ["Request", "Quote", "Crew", "Book", "Job day", "Money", "Done"] as const;

export type Tone = "info" | "wait" | "go" | "bad" | "done";

/** Which stage of the spine a status belongs to; -1 for an ended job. */
export function phaseOf(status: string): number {
  switch (status) {
    case "Pending review":
      return 0;
    case "Being reviewed":
    case "Quoted":
      return 1;
    case "Quote accepted":
      return 2;
    case "Assigned":
    case "Pending deposit":
    case "time_changed":
      return 3;
    case "Booked":
    case "On the way":
    case "Working":
      return 4;
    case "Pending balance":
      return 5;
    case "Completed":
      return 6;
    default:
      return -1;
  }
}

/** Whose move it is: blue = you, amber = waiting on someone, green = on track, red = needs you. */
export function toneOf(status: string): Tone {
  switch (status) {
    case "Quoted":
    case "Pending deposit":
      return "wait";
    case "time_changed":
    case "Cancelled":
    case "Lost":
    case "Rejected":
      return "bad";
    case "Booked":
    case "On the way":
    case "Working":
      return "go";
    case "Completed":
    case "Archived":
      return "done";
    default:
      return "info";
  }
}

/** What pressing this stage's button does, so nobody has to guess. */
export const AFTER: Record<string, string> = {
  "Pending review": "Opening the ticket starts the review.",
  "Being reviewed": "Send quote: the customer can see the price in their account and accept it.",
  Quoted: "Mark accepted if they said yes by phone or text. Then start offers in the crew panel.",
  "Quote accepted":
    "When the last seat fills, the app picks the start time from the crew's availability and notifies them.",
  Assigned: "Request deposit moves the job to Pending deposit. Book (no deposit) books it now and notifies the crew.",
  "Pending deposit": "Mark deposit paid when Square shows it: the job is booked and the crew gets a notice.",
  time_changed: "The job goes back to where it was once every worker says the new time works.",
  Booked: "Nothing to press. Reminder notices go to the crew on their own; they slide On the way from their phones.",
  "On the way": "Nothing to press. The arrival photo starts the job.",
  Working: "Nothing to press. The job moves on when every worker slides Complete with an After photo.",
  "Pending balance": "Mark balance paid: the job is completed and the crew is told their pay is coming.",
};

const TONE_BOX: Record<Tone, string> = {
  info: "border-[var(--c-accent)] [--now-head:var(--c-accent-soft)]",
  wait: "border-[#e6c27f] [--now-head:rgba(232,163,61,0.16)]",
  go: "border-[#8fcfa9] [--now-head:rgba(31,157,97,0.12)]",
  bad: "border-[var(--c-danger)] [--now-head:rgba(200,64,47,0.1)]",
  done: "border-[var(--c-border)] [--now-head:rgba(61,71,87,0.06)]",
};

/** One of the four big facts across the top of the ticket. */
export function Fact({ label, value, sub, warn = false }: { label: string; value: ReactNode; sub?: ReactNode; warn?: boolean }) {
  return (
    <div className="min-w-0 border-t border-[var(--c-border)] px-4 py-3 first:border-t-0 md:border-l md:border-t-0 md:px-5 md:py-4 md:first:border-l-0">
      <div className="text-[12px] font-semibold text-[var(--c-muted)]">{label}</div>
      <div className="font-heading mt-1 text-[20px] font-extrabold leading-tight text-[var(--c-text)] md:text-[22px]">{value}</div>
      {sub && (
        <div className={`mt-0.5 text-[13.5px] ${warn ? "font-semibold text-[#a86a12]" : "text-[var(--c-muted)]"}`}>{sub}</div>
      )}
    </div>
  );
}

/** The seven-stage bar under the facts. */
export function PhaseBar({ phase }: { phase: number }) {
  const ended = phase < 0;
  return (
    <div className="border-t border-[var(--c-border)] px-4 py-3 md:px-5" aria-label={ended ? "Job ended" : `Stage ${phase + 1} of ${PHASES.length}: ${PHASES[phase]}`}>
      <div className="grid grid-cols-7 gap-1.5">
        {PHASES.map((p, i) => (
          <div key={p} className="min-w-0">
            <i
              className={`block h-1.5 rounded-full ${
                ended ? "bg-[var(--c-border)]" : i < phase ? "bg-[#1f8a55]" : i === phase ? "bg-[var(--c-accent)]" : "bg-[var(--c-border)]"
              }`}
            />
            <span
              className={`mt-1 hidden truncate text-[12px] font-semibold sm:block ${
                !ended && i === phase ? "text-[var(--c-text)]" : "text-[var(--c-muted)]"
              }`}
            >
              {p}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Node({ children, kind }: { children: ReactNode; kind: "done" | "now" | "later" | "ended" }) {
  const cls =
    kind === "done"
      ? "border-[#1f8a55] bg-[#1f8a55] text-white"
      : kind === "now"
        ? "border-[var(--c-text)] bg-white text-[var(--c-text)]"
        : kind === "ended"
          ? "border-[var(--c-danger)] bg-[var(--c-danger)] text-white"
          : "border-[var(--c-border)] bg-[var(--c-bg)] text-[var(--c-muted)]";
  return (
    <span className={`relative z-[1] grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 text-[13px] font-extrabold md:h-10 md:w-10 ${cls}`}>
      {children}
    </span>
  );
}

/**
 * The spine. `receipts[i]` is the one-line summary of a finished stage,
 * `later[i]` what a coming stage will do, and `now` the current stage's
 * workspace.
 */
export function FlowSpine({
  phase,
  receipts,
  later,
  now,
}: {
  phase: number;
  receipts: (string | null)[];
  later: string[];
  now: ReactNode;
}) {
  const ended = phase < 0;
  return (
    <div className="relative flex min-w-0 flex-col gap-2.5">
      <div aria-hidden className="absolute bottom-5 left-[15px] top-5 w-0.5 bg-[var(--c-border)] md:left-[19px]" />
      {PHASES.map((p, i) => {
        if (ended) {
          if (!receipts[i]) return null;
          return (
            <div key={p} className="flex min-w-0 items-center gap-2.5 md:gap-3">
              <Node kind="done">✓</Node>
              <Receipt name={p} text={receipts[i]} />
            </div>
          );
        }
        if (i < phase) {
          return (
            <div key={p} className="flex min-w-0 items-center gap-2.5 md:gap-3">
              <Node kind="done">✓</Node>
              <Receipt name={p} text={receipts[i]} />
            </div>
          );
        }
        if (i === phase) {
          return (
            <div key={p} className="flex min-w-0 items-start gap-2.5 md:gap-3">
              <Node kind="now">{i + 1}</Node>
              <div className="min-w-0 flex-1">{now}</div>
            </div>
          );
        }
        return (
          <div key={p} className="flex min-w-0 items-center gap-2.5 md:gap-3">
            <Node kind="later">{i + 1}</Node>
            <div className="flex min-h-10 min-w-0 items-center gap-2 px-1 text-[14px]">
              <b className="shrink-0 font-semibold text-[var(--c-muted)]">{p}</b>
              <span className="truncate text-[var(--c-muted)] opacity-80">{later[i]}</span>
            </div>
          </div>
        );
      })}
      {ended && (
        <div className="flex min-w-0 items-start gap-2.5 md:gap-3">
          <Node kind="ended">✕</Node>
          <div className="min-w-0 flex-1">{now}</div>
        </div>
      )}
    </div>
  );
}

function Receipt({ name, text }: { name: string; text: string | null }) {
  return (
    <div className="flex min-h-10 min-w-0 items-center gap-2 px-1 text-[14px]">
      <b className="shrink-0 font-bold text-[var(--c-text)]">{name}</b>
      <span className="truncate text-[var(--c-muted)]">{text ?? "Done"}</span>
    </div>
  );
}

/** The current stage, opened up: coloured head, the stage's tools, and what the button does. */
export function NowWorkspace({
  tag,
  tone,
  head,
  children,
  after,
}: {
  tag: string;
  tone: Tone;
  /** The status, its hint and its buttons, on the coloured head. */
  head: ReactNode;
  children?: ReactNode;
  after?: string;
}) {
  return (
    <section className={`overflow-hidden rounded-[18px] border-2 bg-white shadow-[0_10px_30px_rgba(15,27,46,0.08)] ${TONE_BOX[tone]}`}>
      <div className="flex flex-col gap-2 bg-[var(--now-head)] px-4 pb-4 pt-3 md:px-5">
        <span className="self-start rounded-md bg-white/70 px-2 py-0.5 text-[11px] font-extrabold tracking-[0.6px] text-[var(--c-text)]">
          {tag}
        </span>
        {head}
      </div>
      {children && <div className="flex flex-col gap-4 px-4 py-4 md:px-5">{children}</div>}
      {after && (
        <div className="border-t border-[var(--c-border)] bg-[#fffdf8] px-4 py-3 text-[13.5px] text-[var(--c-muted)] md:px-5">
          {after}
        </div>
      )}
    </section>
  );
}
