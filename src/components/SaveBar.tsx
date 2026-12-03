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
    // Glass action bar pinned to the bottom of the screen: the status (or
    // error) on the left, the controls on the right.
    <div className="ui-glass fixed inset-x-0 bottom-0 z-30 border-t border-[var(--c-border)] pb-[env(safe-area-inset-bottom)]">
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
  );
}
