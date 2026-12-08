"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Re-reads the page's server data every few seconds while the tab is open and
 * visible, and at once when the person comes back to it. What they typed and
 * where they scrolled stay put: only the server-rendered data is replaced.
 * So a job taken by a worker, a new offer, or a paid deposit shows up without
 * a reload.
 */
export default function AutoRefresh({ seconds = 10 }: { seconds?: number }) {
  const router = useRouter();

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;

    const tick = () => {
      if (document.visibilityState === "visible" && navigator.onLine !== false) router.refresh();
    };
    const startTimer = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(tick, seconds * 1000);
    };
    const onBack = () => {
      if (document.visibilityState === "visible") {
        tick();
        startTimer();
      }
    };

    startTimer();
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    window.addEventListener("online", onBack);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
      window.removeEventListener("online", onBack);
    };
  }, [router, seconds]);

  return null;
}
