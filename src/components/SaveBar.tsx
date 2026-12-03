"use client";

/**
 * Floating save control.
 *
 * This was a full-width band pinned to the bottom, which spent the whole
 * viewport width on one button and covered a row of whatever was underneath.
 * Now it floats bottom-right, and the status rides beside it as a chip
 * instead of claiming its own column.
 */
export default function SaveBar({
  onSave,
  pending,
  status,
  error,
  children,
  label = "Save",
}: {
  onSave: () => void;
  pending: boolean;
  status?: string | null;
  error?: string | null;
  children?: React.ReactNode;
  label?: string;
}) {
  const message = error ?? status ?? null;

  return (
    <>
      {/* Spacer in the scroll flow: the bar is fixed, so this lets the last field scroll clear it. */}
      <div aria-hidden className="h-20" />
      {/* Glass action bar: the status (or error) on the left, the controls on the right.
          On phones it sits directly above the staff tab bar (61px tall, plus the
          home-indicator inset, which the tab bar pads itself). Desktop keeps the bottom edge. */}
      <div className="ui-glass fixed inset-x-0 bottom-[calc(61px_+_env(safe-area-inset-bottom))] z-30 border-t border-[var(--c-border)] pb-0 md:bottom-0 md:pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex w-full max-w-6xl items-center gap-2.5 px-4 pb-3 pt-3 md:px-6">
          <p
            className={`min-w-0 flex-1 truncate text-[15px] ${
              error ? "font-semibold text-[var(--c-danger)]" : message ? "font-semibold text-[var(--c-good)]" : "text-[var(--c-muted)]"
            }`}
            role={error ? "alert" : undefined}
          >
            {message ?? ""}
          </p>

          {children}

          <button type="button" onClick={onSave} disabled={pending} className="btn btn-primary ui-btn-md shrink-0 px-6">
            {pending ? "Saving…" : label}
          </button>
        </div>
      </div>
    </>
  );
}
