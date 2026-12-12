"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/** Screens whose background drifts with the scroll. The request form and the ticket stay still. */
const PARALLAX_PATHS = ["/c", "/c/jobs", "/c/account"];
/** How far the photo moves per pixel scrolled, and the most it may move (the photo is taller than the screen). */
const RATE = 0.25;
const MAX_SHIFT = 240;

/** The blurred, darkened couch photo behind every customer screen. */
export default function CustomerBackdrop() {
  const photo = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const el = photo.current;
    const scroller = document.querySelector<HTMLElement>(".app-content");
    if (!el) return;
    el.style.transform = "";
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!scroller || still || !PARALLAX_PATHS.includes(pathname)) return;

    let frame = 0;
    const move = () => {
      frame = 0;
      el.style.transform = `translate3d(0, ${-Math.min(scroller.scrollTop * RATE, MAX_SHIFT)}px, 0)`;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(move);
    };
    move();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [pathname]);

  return (
    <div aria-hidden className="cust-bg">
      <div ref={photo} className="cust-bg-photo" />
      <div className="cust-bg-dark" />
    </div>
  );
}
