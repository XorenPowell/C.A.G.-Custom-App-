import type { HTMLAttributes } from "react";

/**
 * A white customer card with the drop shadow. `hero` is the big Now card
 * (3px white glowing border); `tone` recolours that border for live and
 * time-change cards.
 */
export default function CustomerCard({
  hero = false,
  tone,
  className = "",
  ...rest
}: HTMLAttributes<HTMLElement> & { hero?: boolean; tone?: "live" | "warn" }) {
  return (
    <section
      data-tone={tone}
      className={`${hero ? "cust-card cust-hero" : "cust-card"} flex min-w-0 flex-col gap-3 ${className}`.trim()}
      {...rest}
    />
  );
}
