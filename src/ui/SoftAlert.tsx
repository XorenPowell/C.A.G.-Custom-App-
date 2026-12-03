"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";

/**
 * A small dialog for "you can't do that yet, and here is how to fix it".
 * Uses the native <dialog>, so focus, Escape and the backdrop come for free.
 * No motion, so it already honours prefers-reduced-motion.
 */
export default function SoftAlert({
  open,
  title,
  message,
  actionLabel,
  actionHref,
  onClose,
}: {
  open: boolean;
  title: string;
  message: string;
  actionLabel?: string;
  actionHref?: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      aria-labelledby="soft-alert-title"
      aria-describedby="soft-alert-message"
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-[var(--c-border)] bg-[var(--c-raised,#fff)] p-5 text-[var(--c-text)] shadow-xl backdrop:bg-black/40 max-sm:mb-4"
    >
      <h2 id="soft-alert-title" className="text-[17px] font-semibold">
        {title}
      </h2>
      <p id="soft-alert-message" className="mt-2 text-[15px] text-[var(--c-muted)]">
        {message}
      </p>
      <div className="mt-5 flex flex-col gap-2">
        {actionLabel && actionHref && (
          <Link href={actionHref} onClick={onClose} className="btn btn-primary min-h-11 w-full">
            {actionLabel}
          </Link>
        )}
        <button type="button" onClick={onClose} className="btn min-h-11 w-full">
          {actionLabel && actionHref ? "Not now" : "OK"}
        </button>
      </div>
    </dialog>
  );
}
