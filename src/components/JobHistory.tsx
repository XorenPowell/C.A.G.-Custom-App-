"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useGlobalTransition } from "@/lib/useGlobalTransition";
import { addJobNote, annotateJobChange } from "@/app/actions/job-history";
import { describeChange, whenLabel } from "@/components/JobHistoryPublic";
import type { HistoryVisibility, JobHistoryRow } from "@/lib/job-history";

const OPTIONS: { value: HistoryVisibility; label: string }[] = [
  { value: "staff", label: "Staff only" },
  { value: "customer", label: "Customer" },
  { value: "worker", label: "Worker" },
  { value: "both", label: "Customer and worker" },
];
const LABEL = Object.fromEntries(OPTIONS.map((o) => [o.value, o.label]));

function Picker({
  value,
  onChange,
  id,
}: {
  value: HistoryVisibility;
  onChange: (v: HistoryVisibility) => void;
  id: string;
}) {
  return (
    <select
      id={id}
      className="input"
      value={value}
      onChange={(e) => onChange(e.target.value as HistoryVisibility)}
    >
      {OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Staff view: every change to the ticket, newest first, with notes you can share. */
export default function JobHistory({
  jobId,
  rows,
  error,
}: {
  jobId: string;
  rows: JobHistoryRow[];
  error?: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useGlobalTransition();
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [vis, setVis] = useState<HistoryVisibility>("staff");
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function begin(r: JobHistoryRow) {
    setOpen(r.id);
    setNote(r.note ?? "");
    setVis(r.visible_to);
    setAdding(false);
    setErr(null);
  }

  function run(fn: () => Promise<{ ok: boolean; error?: string }>) {
    start(async () => {
      setErr(null);
      const res = await fn();
      if (!res.ok) {
        setErr(res.error ?? "Could not save.");
        return;
      }
      setOpen(null);
      setAdding(false);
      setNote("");
      setVis("staff");
      router.refresh();
    });
  }

  if (error) {
    return (
      <p className="rounded-[12px] bg-[var(--c-danger-soft)] px-3 py-2 text-sm text-[var(--c-danger)]">
        Could not load the history: {error}
      </p>
    );
  }

  return (
    <div>
      {!adding ? (
        <button
          type="button"
          className="btn btn-sm mb-2"
          onClick={() => {
            setAdding(true);
            setOpen(null);
            setNote("");
            setVis("staff");
            setErr(null);
          }}
        >
          Add a note to this job
        </button>
      ) : (
        <div className="mb-3 rounded-[var(--r-input)] border border-[var(--c-border)] p-3">
          <div className="field">
            <label className="label" htmlFor="jh-new-note">Note</label>
            <textarea
              id="jh-new-note"
              className="input"
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="jh-new-vis">Who can see it</label>
            <Picker id="jh-new-vis" value={vis} onChange={setVis} />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={pending}
              onClick={() => run(() => addJobNote(jobId, note, vis))}
            >
              {pending ? "Saving…" : "Add note"}
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {rows.length === 0 && !adding && (
        <p className="text-sm text-[var(--c-muted)]">No changes yet.</p>
      )}

      <ul className="m-0 list-none p-0">
        {rows.map((r) => (
          <li key={r.id} className="border-t border-[var(--c-border)] py-2.5 first:border-t-0">
            <p className="text-sm font-semibold text-[var(--c-text)]">
              {r.field === "Note" ? "Note" : describeChange(r)}
            </p>
            <p className="text-xs text-[var(--c-muted)]">
              {[r.changed_by_name, whenLabel(r.changed_at)].filter(Boolean).join(" · ")}
            </p>
            {r.note && open !== r.id && (
              <p className="mt-1 text-sm text-[var(--c-text)]">
                {r.note}{" "}
                <span className="badge badge-neutral text-[10px]">{LABEL[r.visible_to]}</span>
              </p>
            )}
            {open === r.id ? (
              <div className="mt-2">
                <div className="field">
                  <label className="label" htmlFor={`jh-note-${r.id}`}>Note</label>
                  <textarea
                    id={`jh-note-${r.id}`}
                    className="input"
                    rows={2}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor={`jh-vis-${r.id}`}>Who can see it</label>
                  <Picker id={`jh-vis-${r.id}`} value={vis} onChange={setVis} />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={pending}
                    onClick={() => run(() => annotateJobChange(r.id, note, vis))}
                  >
                    {pending ? "Saving…" : "Save note"}
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setOpen(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              r.field !== "Note" && (
                <button
                  type="button"
                  className="mt-1 min-h-11 text-xs text-[var(--c-accent)] underline underline-offset-2"
                  onClick={() => begin(r)}
                >
                  {r.note ? "Edit note" : "Add note"}
                </button>
              )
            )}
          </li>
        ))}
      </ul>

      {err && (
        <p className="mt-2 rounded-[12px] bg-[var(--c-danger-soft)] px-3 py-2 text-sm text-[var(--c-danger)]">
          {err}
        </p>
      )}
    </div>
  );
}
