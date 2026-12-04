"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveBookCommission, saveOfferTiming, saveOnlineLeadMin } from "./actions";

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
