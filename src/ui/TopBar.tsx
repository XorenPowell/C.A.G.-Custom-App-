import type { ReactNode } from "react";

/**
 * Glass top bar for phone screens: optional back control on the left, a
 * centred title, and an optional control on the right. The whole bar sits
 * under the status bar (safe-area top).
 */
export default function TopBar({
  title,
  left,
  right,
}: {
  title: string;
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <header className="ui-glass sticky top-0 z-30 w-full border-b border-[var(--c-border)] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto flex w-full max-w-6xl items-center gap-1 px-2 py-1 md:px-6">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center">{left}</div>
        <p className="min-w-0 flex-1 truncate text-center text-[17px] font-semibold text-[var(--c-text)]">{title}</p>
        <div className="flex h-11 min-w-11 shrink-0 items-center justify-end">{right}</div>
      </div>
    </header>
  );
}
