/**
 * Steps shown as a row of dots with the current one marked. The step list
 * and the current step come from the caller. An unknown current step
 * shows no marked dot and never crashes.
 */
export default function StatusTrack({
  steps,
  current,
}: {
  steps: { key: string; label: string }[];
  current: string | null | undefined;
}) {
  const idx = steps.findIndex((s) => s.key === current);
  return (
    <ol aria-label="Progress" className="flex w-full min-w-0 items-start gap-1 overflow-x-auto pb-1">
      {steps.map((s, i) => {
        const done = idx >= 0 && i <= idx;
        return (
          <li key={s.key} className="flex min-w-[64px] flex-1 flex-col items-center gap-1.5 text-center">
            <span className={`ui-track-dot ${done ? "ui-track-dot-on" : ""}`} aria-hidden />
            <span className={`text-[11px] font-semibold leading-tight ${done ? "text-[var(--c-text)]" : "text-[var(--c-faint)]"}`}>
              {s.label}
            </span>
            {idx === i && <span className="sr-only">(current)</span>}
          </li>
        );
      })}
    </ol>
  );
}
