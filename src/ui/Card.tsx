import type { HTMLAttributes } from "react";

/** A white card: 16px radius, no border, the two-layer card shadow. */
export default function Card({ className = "", ...rest }: HTMLAttributes<HTMLElement> & { as?: "section" | "div" }) {
  return <section className={`ui-card ${className}`.trim()} {...rest} />;
}
