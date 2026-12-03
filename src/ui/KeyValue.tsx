import type { ReactNode } from "react";

/** Label on the left in muted, value on the right. Shows nothing when the value is missing. */
export default function KeyValue({
  label,
  value,
  last = false,
}: {
  label: string;
  value: ReactNode | null | undefined;
  last?: boolean;
}) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className={`flex min-w-0 gap-3 py-[11px] ${last ? "" : "border-b border-[var(--c-border)]"}`}>
      <span className="shrink-0 whitespace-nowrap text-[var(--c-muted)]">{label}</span>
      <span className="min-w-0 flex-1 break-words text-right font-medium text-[var(--c-text)]">{value}</span>
    </div>
  );
}
