"use client";

import { useEffect, useRef, useState } from "react";
import AcceptQuoteButton from "@/app/c/jobs/AcceptQuoteButton";
import Icon from "@/components/customer/Icon";
import Sheet from "@/components/customer/Sheet";
import type { Clause } from "@/lib/agreement-clauses";

/**
 * The must-read customer agreement. One part is open at a time; ticking
 * "I read this and understand it" opens the next. The name field and Accept
 * stay locked until every part is ticked. It sits inside the Accept form, so
 * the ticks are not submitted: only the signed name goes to the server.
 */
export default function AgreementSheet({
  clauses,
  waiting,
  triggerClassName,
}: {
  clauses: Clause[];
  waiting: boolean;
  triggerClassName: string;
}) {
  const [done, setDone] = useState(0);
  const current = useRef<HTMLDivElement>(null);
  const total = clauses.length;
  const ready = done === total;

  // Keep the newly opened part in view when the sheet is taller than the screen.
  useEffect(() => {
    if (done) current.current?.scrollIntoView({ block: "nearest" });
  }, [done]);

  return (
    <Sheet title="Before you accept" trigger="Review & accept" triggerClassName={triggerClassName}>
      <p className="text-[15px] leading-[22px] text-[var(--c-muted)]">
        This is your agreement with us. Please read each part and confirm you understand it.
      </p>

      <div className="flex items-center gap-2.5">
        <div className="flex min-w-0 flex-1 gap-[5px]" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
          {clauses.map((_, i) => (
            <i key={i} className={`h-[5px] min-w-0 flex-1 rounded-[3px] ${i < done ? "bg-[var(--c-good)]" : "bg-[var(--c-border)]"}`} />
          ))}
        </div>
        <p className="shrink-0 text-[13px] font-semibold text-[var(--c-muted)]">
          {done} of {total}
        </p>
      </div>

      {clauses.map((c, i) => {
        const isDone = i < done;
        const isOpen = i === done;
        return (
          <div
            key={i}
            ref={isOpen ? current : undefined}
            className={`flex flex-col gap-3 rounded-[16px] bg-white p-4 ${isOpen ? "slide-next border-2 border-[var(--c-brand)]" : "border border-[var(--c-border)]"} ${!isDone && !isOpen ? "opacity-55" : ""}`}
          >
            <div className="flex items-center gap-3">
              <span
                className={`flex size-[30px] shrink-0 items-center justify-center rounded-full text-[14px] font-bold ${isDone ? "bg-[#e3f5eb] text-[var(--c-good)]" : isOpen ? "bg-[var(--c-brand)] text-white" : "bg-[var(--c-raised)] text-[var(--c-muted)]"}`}
              >
                {isDone ? <Icon name="check" size={14} /> : i + 1}
              </span>
              <h3 className={`min-w-0 flex-1 break-words text-[17px] font-bold ${isDone || isOpen ? "text-[var(--c-text)]" : "text-[var(--c-muted)]"}`}>{c.title}</h3>
            </div>
            {isDone && <p className="whitespace-pre-line break-words text-[14px] leading-5 text-[var(--c-muted)]">{c.text}</p>}
            {isOpen && (
              <>
                <p className="whitespace-pre-line break-words text-[16px] leading-[25px] text-[var(--c-text)]">{c.text}</p>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-[12px] bg-[var(--c-raised)] p-3.5 text-[15px] font-semibold">
                  <input type="checkbox" checked={false} onChange={() => setDone(i + 1)} className="size-[26px] shrink-0 accent-[var(--c-brand)]" />
                  I read this and understand it
                </label>
              </>
            )}
          </div>
        );
      })}

      <div>
        <label className="cust-label" htmlFor="sign_name">Sign with your full name</label>
        <input
          id="sign_name"
          name="signed_name"
          required
          disabled={!ready}
          placeholder={ready ? undefined : `Unlocks after all ${total} parts`}
          className="cust-input disabled:bg-[var(--c-raised)]"
          autoComplete="name"
        />
      </div>
      <AcceptQuoteButton blocked={waiting} disabled={!ready} label="Accept" />
    </Sheet>
  );
}
