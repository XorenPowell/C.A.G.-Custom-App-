import Link from "next/link";
import type { TabItem } from "./nav";

/**
 * Bottom tab bar, glass, safe-area padded. Items come from a config array
 * (src/ui/nav.ts). The active item is passed in by the caller.
 */
export default function TabBar({
  items,
  activeHref,
  label,
}: {
  items: readonly TabItem[];
  activeHref: string | null;
  label: string;
}) {
  return (
    <nav
      aria-label={label}
      className="ui-glass fixed inset-x-0 bottom-0 z-30 border-t border-[var(--c-border)] pb-[env(safe-area-inset-bottom)]"
    >
      <ul className="mx-auto flex w-full max-w-6xl">
        {items.map((item) => {
          const on = item.href === activeHref;
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 px-2 py-1.5 text-[12px] font-semibold ${
                  on ? "text-[var(--c-accent)]" : "text-[var(--c-muted)]"
                }`}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
