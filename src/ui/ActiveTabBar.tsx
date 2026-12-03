"use client";

import { usePathname } from "next/navigation";
import TabBar from "./TabBar";
import type { TabItem } from "./nav";

/**
 * A tab bar that marks the item whose href is the longest prefix of the
 * current path, so /w/jobs/123 lights Jobs and /w/crew lights My crew.
 */
export default function ActiveTabBar({
  items,
  label,
  hiddenOn = [],
}: {
  items: readonly TabItem[];
  label: string;
  /** Path prefixes where the bar is hidden (a screen with its own bottom action bar). */
  hiddenOn?: readonly string[];
}) {
  const pathname = usePathname();
  if (hiddenOn.some((p) => pathname.startsWith(p))) return null;
  const activeHref = items.reduce<string | null>((best, item) => {
    const match = pathname === item.href || pathname.startsWith(item.href + "/");
    if (!match) return best;
    return best === null || item.href.length > best.length ? item.href : best;
  }, null);
  return <TabBar items={items} activeHref={activeHref} label={label} />;
}
