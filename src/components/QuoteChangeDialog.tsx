"use client";

import { useEffect, useRef } from "react";

/**
 * Stops a change that would put a quoted job back a step: the dispatcher
 * either keeps things as they are or confirms the quote is updated.
 */
export default function QuoteChangeDialog({
  open,
  onConfirm,
  onCancel,
  busy = false,
}: {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) cancelRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-[4px] transition-opacity duration-150 motion-safe:starting:opacity-0">
      <div role="alertdialog" aria-modal="true" aria-labelledby="quote-change-title" className="card card-pad w-full max-w-sm">
        <h2 id="quote-change-title" className="h2 mb-2">
          Update the quote?
        </h2>
        <p className="text-sm text-[var(--color-muted)]">
          This will update the quote, putting the job back a step. Are you sure?
        </p>
        <div className="mt-4 flex gap-2">
          <button ref={cancelRef} type="button" className="btn flex-1" onClick={onCancel} disabled={busy}>
            Keep as is
          </button>
          <button type="button" className="btn btn-primary flex-1" onClick={onConfirm} disabled={busy}>
            {busy ? "Updating…" : "Yes, update the quote"}
          </button>
        </div>
      </div>
    </div>
  );
}
