"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { addUnavailable, removeUnavailable } from "@/app/actions/worker-money";

export type StripDay = {
  date: string;
  letter: string;
  num: number;
  today: boolean;
  /** A job of mine is on this day. */
  booked: boolean;
  /** An all-day "can't work" block covers it, and the id of a single-day one that a tap can remove. */
  off: boolean;
  blockId: string | null;
};

/**
 * The week as one row. Tap a free day to mark it "can't work", tap it again
 * to open it up. It writes the same "Times I can't work" data as the profile
 * page. Repeating blocks are shown but changed there.
 */
export default function WeekStrip({ days }: { days: StripDay[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  function toggle(d: StripDay) {
    start(async () => {
      const res = d.off && d.blockId ? await removeUnavailable(d.blockId) : await addUnavailable({ on_date: d.date });
      if (!res.error) router.refresh();
    });
  }

  return (
    <div className="flex justify-between gap-1" role="group" aria-label="This week">
      {days.map((d) => {
        const locked = d.booked || (d.off && !d.blockId);
        return (
          <button
            key={d.date}
            type="button"
            disabled={pending || locked}
            aria-pressed={d.off}
            aria-label={`${d.date}${d.booked ? ", booked" : d.off ? ", can't work" : ", free"}`}
            onClick={() => toggle(d)}
            className={`flex min-h-[64px] flex-1 flex-col items-center justify-center gap-0.5 rounded-[14px] border text-[13px] ${
              d.today ? "border-[var(--c-accent)]" : "border-[var(--c-border)]"
            } ${d.off ? "border-dashed bg-transparent text-[var(--c-faint)]" : "bg-[var(--c-panel)]"} disabled:opacity-100`}
          >
            <span className="text-[12px] text-[var(--c-muted)]">{d.letter}</span>
            <span className={`text-[17px] font-bold ${d.off ? "line-through" : ""}`}>{d.num}</span>
            <span aria-hidden className={`size-1.5 rounded-full ${d.booked ? "bg-[var(--c-accent)]" : ""}`} />
          </button>
        );
      })}
    </div>
  );
}
