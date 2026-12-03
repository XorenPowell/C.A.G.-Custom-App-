"use client";

import { useRef, useState } from "react";

/**
 * Slide to confirm. Only the knob moves. It fires once the knob reaches the
 * end, snaps back if released earlier, and also fires on a long press
 * (held still for 800ms) and on Enter or Space, so keyboard and
 * assistive-tech users can confirm too.
 */
const LONG_PRESS_MS = 800;
const MOVE_SLOP_PX = 8;
const CONFIRM_AT = 0.92;

export default function SlideToConfirm({
  label,
  onConfirm,
  disabled = false,
}: {
  label: string;
  onConfirm: () => void;
  disabled?: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const startX = useRef(0);
  const startY = useRef(0);
  const dragging = useRef(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fired, setFired] = useState(false);

  function maxTravel(): number {
    const track = trackRef.current;
    const knob = knobRef.current;
    if (!track || !knob) return 0;
    return track.clientWidth - knob.clientWidth - 8;
  }

  function place(x: number) {
    if (knobRef.current) knobRef.current.style.transform = `translate3d(${x}px,0,0)`;
  }

  function clearTimer() {
    if (pressTimer.current) {
      clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  }

  function fire() {
    clearTimer();
    dragging.current = false;
    place(0);
    setFired(true);
    onConfirm();
    setTimeout(() => setFired(false), 400);
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (disabled || fired) return;
    dragging.current = true;
    startX.current = e.clientX;
    startY.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
    clearTimer();
    pressTimer.current = setTimeout(() => {
      if (dragging.current) fire();
    }, LONG_PRESS_MS);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    e.preventDefault();
    const dx = e.clientX - startX.current;
    const dy = e.clientY - startY.current;
    if (Math.abs(dx) > MOVE_SLOP_PX || Math.abs(dy) > MOVE_SLOP_PX) clearTimer();
    const max = maxTravel();
    place(Math.min(Math.max(dx, 0), max));
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    clearTimer();
    dragging.current = false;
    const dx = Math.max(e.clientX - startX.current, 0);
    const max = maxTravel();
    if (max > 0 && dx >= max * CONFIRM_AT) {
      fire();
      return;
    }
    place(0);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if ((e.key === "Enter" || e.key === " ") && !disabled && !fired) {
      e.preventDefault();
      fire();
    }
  }

  return (
    <div
      ref={trackRef}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-disabled={disabled || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      className={`ui-slide relative flex h-14 w-full items-center justify-center rounded-[var(--r-btn)] bg-[var(--c-brand)] text-[17px] font-bold text-[var(--c-brand-ink)] ${
        disabled ? "opacity-60" : ""
      }`}
    >
      <span className="pointer-events-none pl-10 pr-2">{label}</span>
      <div
        ref={knobRef}
        aria-hidden
        className="ui-slide-knob flex h-12 w-12 items-center justify-center rounded-full bg-[var(--c-panel)] text-[var(--c-accent)] shadow-md"
        style={{ transform: "translate3d(0,0,0)" }}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
          <path d="M4 10h11M11 5l5 5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
}
