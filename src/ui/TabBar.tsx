import Link from "next/link";
import type { TabItem } from "./nav";

function TabIcon({ name }: { name?: TabItem["icon"] }) {
  const d =
    name === "home"
      ? "M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"
      : name === "user"
        ? "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 8a7 7 0 0 1 14 0"
        : "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01";
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden className="shrink-0">
      <path d={d} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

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
                className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 px-2 py-1.5 text-[11px] font-semibold ${
                  on ? "text-[var(--c-accent)]" : "text-[var(--c-muted)]"
                }`}
              >
                <TabIcon name={item.icon} />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
