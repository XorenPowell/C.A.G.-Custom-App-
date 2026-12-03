"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import TopBar from "@/ui/TopBar";
import { WORKER_SUBPAGE_PREFIXES } from "@/ui/nav";

/**
 * The worker layout's glass top bar. Titled with the worker's name, or
 * "Profile" on the profile hub. Sub-pages draw their own bar (back arrow and
 * title), so this one steps aside there.
 */
export default function WorkerBar({ name, right }: { name: string; right?: ReactNode }) {
  const pathname = usePathname();
  if (WORKER_SUBPAGE_PREFIXES.some((p) => pathname.startsWith(p))) return null;
  return <TopBar title={pathname === "/w/profile" ? "Profile" : name} right={right} />;
}
