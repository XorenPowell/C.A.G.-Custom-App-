import type { JobHistoryRow } from "@/lib/job-history";

const TZ = "America/Chicago";

function fmtDate(v: string): string {
  const [y, m, d] = v.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
}

function fmtTime(v: string): string {
  const [h, m] = v.split(":").map(Number);
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Dates and times come out of the database as raw text; show them as words. */
export function prettyValue(v: string | null): string {
  if (v == null || v === "") return "none";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtDate(v);
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(v)) return fmtTime(v);
  return v;
}

/** "Arrival time changed 9:00 AM → 9:15 AM" */
export function describeChange(r: JobHistoryRow): string {
  if (r.field === "Note") return "Note";
  if (r.field === "Quote change requested") return "Quote change requested";
  if (r.old_value == null && r.new_value != null) return `${r.field}: ${prettyValue(r.new_value)}`;
  if (r.old_value != null && r.new_value == null) return `${r.field}: ${prettyValue(r.old_value)}`;
  return `${r.field} changed ${prettyValue(r.old_value)} → ${prettyValue(r.new_value)}`;
}

export function whenLabel(instant: string): string {
  return new Date(instant).toLocaleString("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Read-only list of the notes and changes the viewer may see. Pass rows from
 * getJobHistory(); the database has already filtered them to this person.
 */
export default function JobHistoryPublic({
  rows,
  error,
}: {
  rows: JobHistoryRow[];
  error?: string | null;
}) {
  if (error) {
    return (
      <p className="rounded-[12px] bg-[var(--c-danger-soft)] px-3 py-2 text-sm text-[var(--c-danger)]">
        Could not load the history: {error}
      </p>
    );
  }
  if (rows.length === 0) {
    return <p className="text-sm text-[var(--c-muted)]">Nothing to show yet.</p>;
  }
  return (
    <ul className="m-0 list-none p-0">
      {rows.map((r) => (
        <li key={r.id} className="border-t border-[var(--c-border)] py-2.5 first:border-t-0">
          <p className="text-sm font-semibold text-[var(--c-text)]">
            {r.field === "Note" ? r.note : describeChange(r)}
          </p>
          {r.field !== "Note" && r.note && (
            <p className="mt-0.5 text-sm text-[var(--c-text)]">{r.note}</p>
          )}
          <p className="mt-0.5 text-xs text-[var(--c-muted)]">{whenLabel(r.changed_at)}</p>
        </li>
      ))}
    </ul>
  );
}
