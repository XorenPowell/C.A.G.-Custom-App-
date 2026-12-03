/**
 * Progress as a row of segments: each step is one bar, the steps reached
 * are filled with the accent ramp. The step list and the current step come
 * from the caller. An unknown current step shows no filled segment and
 * never crashes.
 */
export default function StatusTrack({
  steps,
  current,
}: {
  steps: readonly { key: string; label: string }[];
  current: string | null | undefined;
}) {
  const idx = steps.findIndex((s) => s.key === current);
  return (
    <ol aria-label="Progress" className="flex w-full min-w-0 gap-1">
      {steps.map((s, i) => {
        const done = idx >= 0 && i <= idx;
        return (
          <li
            key={s.key}
            aria-current={idx === i ? "step" : undefined}
            title={s.label}
            className={`h-1 min-w-0 flex-1 rounded-[2px] ${done ? "ui-track-on" : "bg-[var(--c-border)]"}`}
          >
            <span className="sr-only">{s.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
