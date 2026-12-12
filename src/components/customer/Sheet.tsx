"use client";

import { useRef, type ReactNode } from "react";

/**
 * A bottom sheet (a centred dialog on desktop) opened by its own trigger
 * button. Closes on the X, on Escape and on a tap outside it.
 */
export default function Sheet({
  title,
  trigger,
  triggerClassName,
  children,
}: {
  title: string;
  trigger: ReactNode;
  triggerClassName: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={triggerClassName} onClick={() => ref.current?.showModal()}>
        {trigger}
      </button>
      <dialog
        ref={ref}
        aria-label={title}
        className="cust-sheet"
        onClick={(e) => {
          if (e.target === ref.current) ref.current?.close();
        }}
      >
        <div className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <h2 className="font-heading min-w-0 flex-1 text-[20px] font-bold leading-[1.2]">{title}</h2>
            <button
              type="button"
              aria-label="Close"
              onClick={() => ref.current?.close()}
              className="flex size-11 shrink-0 items-center justify-center text-[22px] text-[var(--c-muted)]"
            >
              ✕
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
