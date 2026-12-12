"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Re-reads the page's server data every few seconds while the tab is open and
 * visible, and at once when the person comes back to it. What they typed and
 * where they scrolled stay put: only the server-rendered data is replaced.
 * So a job taken by a worker, a new offer, or a paid deposit shows up without
 * a reload.
 *
 * Changes arrive instantly over Supabase Realtime (the `job_changes` table,
 * which Postgres row-level security limits to jobs this person can see); the
 * timer stays as a fallback in case the socket drops.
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

    const supabase = createClient();
    let debounce: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel(`job-changes-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "job_changes" }, () => {
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(tick, 400);
      })
      .subscribe();

    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    window.addEventListener("online", onBack);
    return () => {
      if (timer) clearInterval(timer);
      if (debounce) clearTimeout(debounce);
      supabase.removeChannel(channel);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
      window.removeEventListener("online", onBack);
    };
  }, [router, seconds]);

  return null;
}
