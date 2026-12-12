"use client";

import { motion, useReducedMotion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useRef } from "react";

/** Springs in from the right, like a pushed screen. */
const SPRING = { type: "spring", stiffness: 420, damping: 38, mass: 0.9 } as const;
/** A swipe must start this close to the left edge, and travel this far, to go back. */
const EDGE = 24;
const TRAVEL = 70;

/**
 * Re-rendered on every route change, so each screen slides in on a spring.
 * A swipe from the left edge goes back. Reduced motion keeps only a fade.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const start = useRef<{ x: number; y: number } | null>(null);

  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, x: 36 }}
      animate={{ opacity: 1, x: 0 }}
      transition={reduce ? { duration: 0.12 } : SPRING}
      onTouchStart={(e) => {
        const t = e.touches[0];
        start.current = t.clientX <= EDGE ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchEnd={(e) => {
        const s = start.current;
        start.current = null;
        const t = e.changedTouches[0];
        if (s && t.clientX - s.x > TRAVEL && Math.abs(t.clientY - s.y) < TRAVEL && window.history.length > 1) router.back();
      }}
    >
      {children}
    </motion.div>
  );
}
