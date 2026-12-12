"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveBookCommission, saveOfferTiming, saveOnlineLeadMin, saveReminderRule } from "./actions";

function Feedback({ error, message }: { error: string | null; message: string | null }) {
  if (error)
    return (
      <p role="alert" className="text-sm text-[var(--color-danger)]">
        {error}
      </p>
    );
  if (message) return <p className="text-sm text-[var(--color-good)]">{message}</p>;
  return null;
}

/** How long offers wait, and how much time a worker may ask for. */
export function OfferTimingForm(props: { open: number; accept: number; holdDefault: number; holdMax: number }) {
  const router = useRouter();
  const [v, setV] = useState(props);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const field = (key: keyof typeof v, label: string, hint: string) => (
    <div className="field">
      <label className="label" htmlFor={`t-${key}`}>
        {label}
      </label>
      <input
        id={`t-${key}`}
        type="number"
        min={1}
        className="input"
        value={v[key]}
        onChange={(e) => setV({ ...v, [key]: Number(e.target.value) })}
      />
      <p className="muted mt-1 text-xs">{hint}</p>
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
        {field("open", "Seconds to open an offer", "Then it passes to the next worker.")}
        {field("accept", "Seconds to take it once opened", "Then it passes to the next worker.")}
        {field("holdDefault", "Need time: default minutes", "What the worker's picker starts at.")}
        {field("holdMax", "Need time: most minutes", "The longest a worker can ask for.")}
      </div>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            setMessage(null);
            const res = await saveOfferTiming(v);
            if (res.error) setError(res.error);
            else {
              setMessage(res.message ?? "Saved.");
              router.refresh();
            }
          })
        }
      >
        {pending ? "Saving…" : "Save offer timing"}
      </button>
      <Feedback error={error} message={message} />
    </div>
  );
}

export type ReminderRule = {
  key: string;
  label: string;
  minutes_before: number | null;
  at_local_time: string | null;
  enabled: boolean;
};

/** Reminder texts to a booked job's crew: on/off, and when (minutes before start, or a time of day). */
export function ReminderRulesForm({ rules }: { rules: ReminderRule[] }) {
  return (
    <div className="space-y-3">
      <ul className="divide-y divide-[var(--color-line)]">
        {rules.map((r) => (
          <ReminderRuleRow key={r.key} rule={r} />
        ))}
      </ul>
      <p className="muted text-xs">
        Notices go to the crew of each booked job. They send once Twilio is connected; until then they show in the app.
      </p>
    </div>
  );
}

function ReminderRuleRow({ rule }: { rule: ReminderRule }) {
  const router = useRouter();
  const usesMinutes = rule.minutes_before !== null;
  const [enabled, setEnabled] = useState(rule.enabled);
  const [minutes, setMinutes] = useState(rule.minutes_before ?? 0);
  const [at, setAt] = useState(rule.at_local_time ? rule.at_local_time.slice(0, 5) : "07:00");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <li className="card-pad flex flex-col gap-2 py-2 sm:flex-row sm:items-center">
      <label className="flex flex-1 items-center gap-2 font-semibold">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          aria-label={`Send “${rule.label}” notices`}
        />
        <span>{rule.label}</span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {usesMinutes ? (
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={1440}
            className="input w-24"
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            aria-label={`${rule.label}: minutes before start`}
          />
        ) : (
          <input
            type="time"
            className="input w-32"
            value={at}
            onChange={(e) => setAt(e.target.value)}
            aria-label={`${rule.label}: time of day`}
          />
        )}
        <span className="text-sm">{usesMinutes ? "minutes before start" : "time of day"}</span>
        <button
          type="button"
          className="btn btn-sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              setMessage(null);
              const res = await saveReminderRule({
                key: rule.key,
                enabled,
                minutes: usesMinutes ? minutes : null,
                at: usesMinutes ? null : at || null,
              });
              if (res.error) setError(res.error);
              else {
                setMessage(res.message ?? "Saved.");
                router.refresh();
              }
            })
          }
        >
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
      <Feedback error={error} message={message} />
    </li>
  );
}

/** One dispatcher's commission %. Empty = the company default. */
export function BookCommissionRow({
  bookId,
  name,
  percent,
  defaultPercent,
}: {
  bookId: string;
  name: string;
  percent: number | null;
  defaultPercent: number;
}) {
  const router = useRouter();
  const [value, setValue] = useState(percent === null ? "" : String(percent));
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <li className="card-pad flex flex-col gap-2 py-2 sm:flex-row sm:items-center">
      <span className="flex-1 font-semibold">{name}</span>
      <div className="flex items-center gap-2">
        <input
          type="number"
          step="0.1"
          min={0}
          max={100}
          className="input w-24"
          placeholder={String(defaultPercent)}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={`Commission % for ${name}`}
        />
        <span className="text-sm">%</span>
        <button
          type="button"
          className="btn btn-sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError(null);
              setMessage(null);
              const res = await saveBookCommission(bookId, value);
              if (res.error) setError(res.error);
              else {
                setMessage(res.message ?? "Saved.");
                router.refresh();
              }
            })
          }
        >
          Save
        </button>
      </div>
      <Feedback error={error} message={message} />
    </li>
  );
}

/** Be online by: the minimum minutes before arrival. Dispatchers can raise a seat, never lower it. */
export function OnlineLeadForm({ minutes }: { minutes: number }) {
  const router = useRouter();
  const [value, setValue] = useState(minutes);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <div className="field">
        <label className="label" htmlFor="online-lead-min">
          Minutes before arrival (minimum)
        </label>
        <input
          id="online-lead-min"
          type="number"
          inputMode="numeric"
          min={0}
          max={240}
          className="input"
          value={value}
          onChange={(e) => setValue(Number(e.target.value))}
        />
        <p className="muted mt-1 text-xs">
          Every seat starts here. A dispatcher can give a seat more time, never less.
        </p>
      </div>
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            setMessage(null);
            const res = await saveOnlineLeadMin(value);
            if (res.error) setError(res.error);
            else {
              setMessage(res.message ?? "Saved.");
              router.refresh();
            }
          })
        }
      >
        {pending ? "Saving…" : "Save"}
      </button>
      <Feedback error={error} message={message} />
    </div>
  );
}
