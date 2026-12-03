"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Field from "@/ui/Field";
import { useGlobalTransition } from "@/lib/useGlobalTransition";
import { addUnavailable, removeUnavailable } from "@/app/actions/worker-money";
import { dateLongDisplay, timeDisplay } from "@/lib/format";
import { TIME_STEP_SECONDS, todayISO } from "@/lib/dates";
import type { Unavailable } from "@/lib/worker-money";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function describe(b: Unavailable): string {
  const when = b.weekday !== null ? `Every ${DAYS[b.weekday]}` : b.end_date && b.end_date !== b.on_date
    ? `${dateLongDisplay(b.on_date)} to ${dateLongDisplay(b.end_date)}`
    : dateLongDisplay(b.on_date);
  const time = b.start_time && b.end_time ? `${timeDisplay(b.start_time)} to ${timeDisplay(b.end_time)}` : "All day";
  return `${when} · ${time}`;
}

export default function AvailabilityForm({ blocks }: { blocks: Unavailable[] }) {
  const router = useRouter();
  const [pending, start] = useGlobalTransition();
  const [error, setError] = useState<string | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [date, setDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [weekday, setWeekday] = useState("1");
  const [allDay, setAllDay] = useState(true);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [label, setLabel] = useState("");

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null);
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        setError(r.error ?? "That didn't save. Try again.");
        return;
      }
      after?.();
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {blocks.length === 0 ? (
        <p className="muted text-sm">Nothing blocked out.</p>
      ) : (
        <ul className="flex flex-col">
          {blocks.map((b) => (
            <li key={b.id} className="flex min-h-14 items-center gap-3 border-b border-[var(--c-border)] py-2 last:border-b-0">
              <div className="min-w-0 flex-1">
                <div className="text-[15px] font-semibold">{describe(b)}</div>
                {b.label && <div className="muted truncate text-sm">{b.label}</div>}
              </div>
              <button
                type="button"
                disabled={pending}
                className="btn ui-btn-md shrink-0"
                aria-label={`Remove ${describe(b)}`}
                onClick={() => run(() => removeUnavailable(b.id))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-3 border-t border-[var(--c-border)] pt-4">
        <h2 className="font-heading text-[17px] font-bold">Block out a time</h2>
        <label className="flex min-h-11 items-center gap-3 text-[15px]">
          <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
          Repeats every week
        </label>
        {repeat ? (
          <Field label="Day" htmlFor="una-day">
            <select id="una-day" className="input" value={weekday} onChange={(e) => setWeekday(e.target.value)}>
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Date" htmlFor="una-date">
              <input id="una-date" type="date" className="input" min={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Last day (if more than one)" htmlFor="una-end">
              <input id="una-end" type="date" className="input" min={date || todayISO()} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
            </Field>
          </div>
        )}
        <label className="flex min-h-11 items-center gap-3 text-[15px]">
          <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          All day
        </label>
        {!allDay && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="From" htmlFor="una-from">
              <input id="una-from" type="time" step={TIME_STEP_SECONDS} className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="To" htmlFor="una-to">
              <input id="una-to" type="time" step={TIME_STEP_SECONDS} className="input" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </div>
        )}
        <Field label="Note (optional)" htmlFor="una-label">
          <input id="una-label" className="input" value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-[var(--color-danger)]">
            {error}
          </p>
        )}
        <button
          type="button"
          disabled={pending}
          className="btn btn-primary ui-btn-md w-full"
          onClick={() =>
            run(
              () =>
                addUnavailable({
                  on_date: repeat ? null : date,
                  end_date: repeat ? null : endDate,
                  weekday: repeat ? Number(weekday) : null,
                  start_time: allDay ? null : from,
                  end_time: allDay ? null : to,
                  label,
                }),
              () => {
                setDate("");
                setEndDate("");
                setFrom("");
                setTo("");
                setLabel("");
              },
            )
          }
        >
          Add
        </button>
      </div>
    </div>
  );
}
