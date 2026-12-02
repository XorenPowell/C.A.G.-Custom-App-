"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { assignInquiry } from "@/app/actions/inquiries";
import type { DispatchBookOption } from "@/lib/home";

/** Sends one unassigned request to a dispatcher's book. Local Admin only. */
export default function AssignInquiry({
  jobId,
  books,
}: {
  jobId: string;
  books: DispatchBookOption[];
}) {
  const router = useRouter();
  const [bookId, setBookId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function assign() {
    setError(null);
    startTransition(async () => {
      const result = await assignInquiry(jobId, bookId);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="mt-2 flex flex-col gap-1.5 sm:flex-row sm:items-center">
      <select
        className="input h-9 flex-1 text-sm"
        value={bookId}
        onChange={(e) => setBookId(e.target.value)}
        disabled={pending}
        aria-label="Dispatcher"
      >
        <option value="">Send to a dispatcher…</option>
        {books.map((b) => (
          <option key={b.id} value={b.id}>
            {b.owner_name}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="btn btn-sm"
        onClick={assign}
        disabled={pending || !bookId}
      >
        {pending ? "Sending…" : "Assign"}
      </button>
      {error ? (
        <p role="alert" className="text-sm text-[var(--color-danger)] sm:basis-full">
          {error}
        </p>
      ) : null}
    </div>
  );
}
