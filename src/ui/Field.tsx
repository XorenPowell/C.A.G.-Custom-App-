import type { ReactNode } from "react";

/** A label over a control. The control is passed in, so names and handlers stay where they are. */
export default function Field({
  label,
  htmlFor,
  hint,
  children,
  className = "",
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`field ${className}`.trim()}>
      <label htmlFor={htmlFor} className="label">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-[12px] text-[var(--c-faint)]">{hint}</p>}
    </div>
  );
}
