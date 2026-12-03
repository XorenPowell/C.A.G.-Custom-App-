"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { reassignJob } from "@/app/actions/admin-jobs";

/**
 * The one control for which dispatcher's book a job is in: send an
 * unassigned job to a book, or move it to another. A job's book is one
 * column (jobs.book_id); this is the only thing that changes it. Local Admin
 * only (checked on the server).
 */
export default function SetDispatcher({
  jobId,
  currentBookId,
  books,
}: {
  jobId: string;
  currentBookId: string | null;
  books: { id: string; owner_name: string }[];
}) {
  const router = useRouter();
  const [bookId, setBookId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function move() {
    setError(null);
    startTransition(async () => {
      const result = await reassignJob(jobId, bookId);
      if (result.error) {
        setError(result.error);
        return;
      }
      setBookId("");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-center">
      <select
        className="input h-8 text-sm"
        value={bookId}
        onChange={(e) => setBookId(e.target.value)}
        disabled={pending}
        aria-label="Move to dispatcher"
      >
        <option value="">{currentBookId ? "Move to…" : "Send to…"}</option>
        {books
          .filter((b) => b.id !== currentBookId)
          .map((b) => (
            <option key={b.id} value={b.id}>
              {b.owner_name}
            </option>
          ))}
      </select>
      <button type="button" className="btn btn-sm" onClick={move} disabled={pending || !bookId}>
        {pending ? "Moving…" : "Move"}
      </button>
      {error ? (
        <span role="alert" className="text-xs text-[var(--color-danger)]">
          {error}
        </span>
      ) : null}
    </div>
  );
}
