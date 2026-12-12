"use client";

import { useRef, useState, useTransition } from "react";
import { requestQuoteChange } from "@/app/actions/job-history";
import Button from "@/ui/Button";
import Icon from "@/components/customer/Icon";

/**
 * The "Questions about this quote?" row. Opens a pop-up on how we price, why it is accurate
 * and who we are; at its bottom, "I'd like to adjust my quote" slides to a
 * second step where the customer says what to change.
 */
export default function QuoteHelp({ jobId }: { jobId: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function open() {
    setStep(1);
    setError(null);
    ref.current?.showModal();
  }
  function close() {
    ref.current?.close();
  }

  return (
    <>
      <button type="button" onClick={open} className="flex min-h-12 w-full items-center justify-between gap-3 text-left text-[16px] font-bold">
        Questions about this quote?
        <Icon name="chevron" />
      </button>
      <dialog
        ref={ref}
        onClick={(e) => {
          if (e.target === ref.current) close();
        }}
        aria-labelledby="quote-help-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[var(--c-border)] bg-[var(--c-raised,#fff)] p-5 text-[var(--c-text)] shadow-xl backdrop:bg-black/40 max-sm:mb-4"
      >
        {step === 1 && (
          <div className="flex flex-col gap-3">
            <h2 id="quote-help-title" className="text-[18px] font-bold">How we price</h2>
            <p className="text-[15px] text-[var(--c-muted)]">
              Your price is what your crew earns for the work, plus any costs for the job and a small service fee. Nothing is hidden, and
              there are no surprise add-ons.
            </p>
            <h3 className="text-[15px] font-semibold">Why it is accurate</h3>
            <p className="text-[15px] text-[var(--c-muted)]">
              A dispatcher looks at your request and plans the crew and the time. If your job is billed by the hour, you pay for the real
              time on the job, counted from the crew&apos;s own check-ins. If it is a flat price, that is what you pay.
            </p>
            <h3 className="text-[15px] font-semibold">Who we are</h3>
            <p className="text-[15px] text-[var(--c-muted)]">
              Call A Guy Chicago. Local crews for moving, assembly, junk haul and cleaning, with a dispatcher who answers your questions.
            </p>
            <Button type="button" variant="secondary" className="w-full" onClick={() => setStep(2)}>
              I&apos;d like to adjust my quote
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={close}>
              Close
            </Button>
          </div>
        )}
        {step === 2 && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(async () => {
                const res = await requestQuoteChange(jobId, text);
                if (res.ok) setStep(3);
                else setError(res.error ?? "Could not send that.");
              });
            }}
          >
            <h2 id="quote-help-title" className="text-[18px] font-bold">Tell us what you&apos;d like to change</h2>
            <textarea
              aria-label="What you would like to change"
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="input"
              placeholder="e.g. Two movers instead of three, or a different day"
            />
            {error && <p role="alert" className="text-sm text-[var(--c-danger)]">{error}</p>}
            <Button type="submit" variant="primary" className="w-full" disabled={pending || !text.trim()}>
              {pending ? "Sending…" : "Send"}
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => setStep(1)}>
              Back
            </Button>
          </form>
        )}
        {step === 3 && (
          <div className="flex flex-col gap-3">
            <h2 id="quote-help-title" className="text-[18px] font-bold">Sent</h2>
            <p className="text-[15px] text-[var(--c-muted)]">Your dispatcher will review it and send an updated quote.</p>
            <Button type="button" variant="primary" className="w-full" onClick={close}>
              OK
            </Button>
          </div>
        )}
      </dialog>
    </>
  );
}
