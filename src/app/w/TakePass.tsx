"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { passOffer, takeJob } from "./actions";

/** Take a seat on an offered or open-board job; Pass only on my own offer. */
export default function TakePass({ jobId, canPass }: { jobId: string; canPass: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run(fn: () => Promise<{ error: string | null }>) {
    start(async () => {
      setError(null);
      const res = await fn();
      if (res.error) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="mt-2">
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-primary flex-1"
          disabled={pending}
          onClick={() => run(() => takeJob(jobId))}
        >
          Take
        </button>
        {canPass && (
          <button
            type="button"
            className="btn flex-1"
            disabled={pending}
            onClick={() => run(() => passOffer(jobId))}
          >
            Pass
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
