import type { ReactNode } from "react";

/** One row of pills: scrolls sideways on a phone, never wraps. */
export default function PillRow({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div role={label ? "group" : undefined} aria-label={label} data-hscroll className="ui-pill-row">
      {children}
    </div>
  );
}
