"use client";

import { useState, type ReactNode } from "react";

export type Stage = { label: string; panel: ReactNode | null };

/**
 * The job ticket's status strip and its sections. The open stage is lit;
 * earlier stages can be tapped to look back, later ones are not reachable
 * yet. Moving between stages slides the section left or right.
 */
export default function StageTabs({ stages, current }: { stages: Stage[]; current: number }) {
  const [open, setOpen] = useState(current);
  const [dir, setDir] = useState<"next" | "prev">("next");

  // A status change (the page refreshes itself) puts the customer on the new stage.
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    setDir("next");
    setOpen(current);
  }

  function go(i: number) {
    if (i === open) return;
    setDir(i > open ? "next" : "prev");
    setOpen(i);
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="cust-strip" role="group" aria-label="Job progress">
        {stages.map((s, i) => {
          const reachable = i <= current && s.panel !== null;
          return (
            <button
              key={i}
              type="button"
              disabled={!reachable}
              onClick={() => go(i)}
              data-reached={i <= current ? "" : undefined}
              aria-current={i === open ? "step" : undefined}
              className="cust-strip-seg"
            >
              <i />
              <span>{s.label}</span>
            </button>
          );
        })}
      </div>
      <div key={open} className={`flex min-w-0 flex-col gap-4 ${dir === "next" ? "slide-next" : "slide-prev"}`}>
        {stages[open]?.panel}
      </div>
    </div>
  );
}
