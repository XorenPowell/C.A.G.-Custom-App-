import type { ReactNode } from "react";
import Link from "next/link";

/**
 * A row in a list card: label/value or any content, with a divider under it.
 * With `href` the whole row is a tappable link, 56px tall, with a chevron.
 */
export default function ListRow({
  children,
  last = false,
  as: Tag = "div",
  href,
}: {
  children: ReactNode;
  last?: boolean;
  as?: "div" | "li";
  href?: string;
}) {
  const divider = last ? "" : "border-b border-[var(--c-border)]";
  if (href) {
    return (
      <Tag className={`min-w-0 ${divider}`}>
        <Link href={href} className="flex min-h-12 min-w-0 items-center gap-3 py-1.5">
          <span className="flex min-w-0 flex-1 items-center gap-3">{children}</span>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden className="shrink-0 text-[var(--c-muted)]">
            <path d="M9 6l6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
      </Tag>
    );
  }
  return (
    <Tag
      className={`flex min-w-0 items-start gap-3 py-[11px] ${divider}`}
    >
      {children}
    </Tag>
  );
}
