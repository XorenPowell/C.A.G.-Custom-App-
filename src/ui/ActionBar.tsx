import type { ReactNode } from "react";

/**
 * Sticky glass action bar at the bottom of a screen. Sits above the tab
 * bar when a screen has one, and keeps its own safe-area padding.
 */
export default function ActionBar({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`ui-glass sticky bottom-0 z-20 flex w-full items-center gap-2.5 border-t border-[var(--c-border)] px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] ${className}`.trim()}
    >
      {children}
    </div>
  );
}
