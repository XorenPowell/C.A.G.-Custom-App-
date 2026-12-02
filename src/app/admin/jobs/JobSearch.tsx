"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Search and the archived box. Results update as you type; the URL keeps the search. */
export default function JobSearch({ q, archived }: { q: string; archived: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [text, setText] = useState(q);
  const [pending, startTransition] = useTransition();

  function push(next: { q?: string; archived?: boolean }) {
    const sp = new URLSearchParams(params.toString());
    const nextQ = next.q ?? text;
    const nextArchived = next.archived ?? archived;
    if (nextQ.trim()) sp.set("q", nextQ.trim());
    else sp.delete("q");
    if (nextArchived) sp.set("archived", "1");
    else sp.delete("archived");
    startTransition(() => router.replace(`${pathname}?${sp.toString()}`));
  }

  return (
    <div className="card card-pad mb-3 flex flex-col gap-2 sm:flex-row sm:items-end">
      <div className="field flex-1">
        <label className="label" htmlFor="job-search">
          Search every job
        </label>
        <input
          id="job-search"
          className="input"
          value={text}
          placeholder="Job number, customer name or phone"
          onChange={(e) => {
            setText(e.target.value);
            push({ q: e.target.value });
          }}
        />
      </div>
      <label className="flex items-center gap-1.5 pb-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-[var(--color-accent)]"
          checked={archived}
          onChange={(e) => push({ archived: e.target.checked })}
        />
        Show archived
      </label>
      {pending ? <span className="muted text-xs">Updating…</span> : null}
    </div>
  );
}
