import type { ReactNode } from "react";

/** A row in a list card: label/value or any content, with a divider under it. */
export default function ListRow({
  children,
  last = false,
  as: Tag = "div",
}: {
  children: ReactNode;
  last?: boolean;
  as?: "div" | "li";
}) {
  return (
    <Tag
      className={`flex min-w-0 items-start gap-3 py-[11px] ${last ? "" : "border-b border-[var(--c-border)]"}`}
    >
      {children}
    </Tag>
  );
}
