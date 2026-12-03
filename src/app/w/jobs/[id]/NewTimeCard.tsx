"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { answerTimeChange } from "./actions";

/** "The time changed to ... Does this work for you?" Yes / No; a No asks what time works. */
export default function NewTimeCard({
  jobId,
  when,
  answer,
  altTime,
}: {
  jobId: string;
  when: string;
  answer: "pending" | "yes" | "no";
  altTime: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [alt, setAlt] = useState("");

  function send(yes: boolean) {
    start(async () => {
      setError(null);
      const res = await answerTimeChange(jobId, yes, alt);
      if (res.error) setError(res.error);
      else {
        setAsking(false);
        router.refresh();
      }
    });
  }

  return (
    <div id="new-time" className="ui-card flex flex-col gap-3">
      {answer === "yes" ? (
        <p className="text-[15px] text-[var(--c-text)]">You said the new time ({when}) works. Thanks.</p>
      ) : answer === "no" ? (
        <p className="text-[15px] text-[var(--c-text)]">
          Thanks, we&apos;ll let you know once the time is confirmed.
          {altTime ? ` You said: ${altTime}.` : ""}
        </p>
      ) : (
        <p className="font-heading text-[20px] font-bold text-[var(--c-text)]">
          The time changed to {when}. Does this work for you?
        </p>
      )}
      {answer !== "yes" && !asking && (
        <div className="flex gap-2">
          <button type="button" className="btn btn-primary min-h-11 flex-1" disabled={pending} onClick={() => send(true)}>
            Yes
          </button>
          <button type="button" className="btn min-h-11 flex-1" disabled={pending} onClick={() => setAsking(true)}>
            No
          </button>
        </div>
      )}
      {asking && (
        <div className="flex flex-col gap-2">
          <label className="label !mb-0" htmlFor="alt-time">
            What time works for you?
          </label>
          <input
            id="alt-time"
            className="input"
            placeholder="e.g. Fri after 12, or any time Saturday"
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
          />
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary min-h-11 flex-1" disabled={pending} onClick={() => send(false)}>
              Send
            </button>
            <button type="button" className="btn min-h-11" onClick={() => setAsking(false)}>
              Back
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-[var(--c-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
