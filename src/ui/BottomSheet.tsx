"use client";

import { animate, motion, useDragControls, useMotionValue, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";

const SPRING = { type: "spring", stiffness: 380, damping: 30 } as const;

/**
 * A sheet fixed to the bottom of the screen with a grab handle. Drag it down
 * to its peek (only the top `peek` px stay showing) and back up; it settles
 * with a spring bounce. Tapping the handle toggles it. `dark` re-points the
 * colour tokens for the worker side. Content above it gets a spacer so
 * nothing ends up underneath.
 */
export default function BottomSheet({
  peek,
  dark = false,
  label,
  children,
}: {
  /** Pixels of the sheet that stay visible when it is dragged down. */
  peek: number;
  dark?: boolean;
  label: string;
  children: ReactNode;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const y = useMotionValue(0);
  const controls = useDragControls();
  const hidden = Math.max(0, height - peek);

  // Bounces up from below on open.
  useEffect(() => {
    if (reduce) return;
    y.set(400);
    animate(y, 0, SPRING);
  }, [reduce, y]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function settle(to: number) {
    animate(y, to, reduce ? { duration: 0.12 } : SPRING);
  }

  return (
    <>
      <div aria-hidden style={{ height }} />
      <motion.div
        ref={ref}
        role="region"
        aria-label={label}
        style={{ y }}
        drag="y"
        dragControls={controls}
        dragListener={false}
        dragConstraints={{ top: 0, bottom: hidden }}
        dragElastic={{ top: 0.12, bottom: 0.05 }}
        onDragEnd={(_, info) => settle(info.velocity.y > 300 || (info.velocity.y > -300 && y.get() > hidden / 2) ? hidden : 0)}
        className={`${dark ? "sheet-dark" : ""} fixed inset-x-0 bottom-0 z-40 mx-auto max-w-3xl rounded-t-[24px] border-t border-[var(--c-border)] bg-[var(--c-bg)] px-4 pb-[calc(env(safe-area-inset-bottom)+16px)] text-[var(--c-text)] shadow-[0_-8px_28px_rgba(0,0,0,0.28)]`}
      >
        <button
          type="button"
          aria-label="Drag, or tap to open or close"
          onPointerDown={(e) => controls.start(e)}
          onClick={() => settle(y.get() > 0 ? 0 : hidden)}
          className="mx-auto flex h-6 w-full touch-none items-center justify-center"
        >
          <span className="h-[5px] w-10 rounded-full bg-[var(--c-border)]" />
        </button>
        <div className="max-h-[calc(85dvh-24px)] overflow-y-auto overscroll-contain">{children}</div>
      </motion.div>
    </>
  );
}
