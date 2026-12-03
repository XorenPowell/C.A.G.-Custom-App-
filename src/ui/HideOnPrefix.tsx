"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

/** Renders its children everywhere except under the given path prefix. Display only. */
export default function HideOnPrefix({ prefix, children }: { prefix: string; children: ReactNode }) {
  const pathname = usePathname();
  if (pathname.startsWith(prefix)) return null;
  return <>{children}</>;
}
