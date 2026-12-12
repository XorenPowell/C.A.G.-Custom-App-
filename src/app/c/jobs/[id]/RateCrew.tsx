"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { submitRating } from "@/app/actions/customer-ticket";
import Button from "@/ui/Button";
import { StarMark } from "@/components/Star";

const TAGS = ["On time", "Careful", "Friendly", "Fast"];

type Person = { job_worker_id: string; first_name: string };
type Entry = { stars: number; tags: string[]; comment: string };

/** Stars 1-5 per worker, quick tags, a comment and an optional tip (recorded only; paid in Square). */
export default function RateCrew({ jobId, crew }: { jobId: string; crew: Person[] }) {
  const router = useRouter();
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [tip, setTip] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const get = (id: string): Entry => entries[id] ?? { stars: 0, tags: [], comment: "" };
  const set = (id: string, patch: Partial<Entry>) => setEntries((p) => ({ ...p, [id]: { ...get(id), ...patch } }));

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        const ratings = crew.map((c) => ({ job_worker_id: c.job_worker_id, ...get(c.job_worker_id) }));
        if (!ratings.some((r) => r.stars > 0)) {
          setError("Tap the stars for at least one person.");
          return;
        }
        const amount = tip.trim() ? Number(tip) : null;
        if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
          setError("Enter the tip as a number, like 20.");
          return;
        }
        start(async () => {
          const res = await submitRating(jobId, ratings, amount);
          if (res.ok) router.refresh();
          else setError(res.error ?? "Could not send your rating.");
        });
      }}
    >
      {crew.map((c) => {
        const en = get(c.job_worker_id);
        return (
          <fieldset key={c.job_worker_id} className="flex min-w-0 flex-col gap-2">
            <legend className="text-[16px] font-semibold text-[var(--c-text)]">{c.first_name}</legend>
            <div className="flex gap-1" role="radiogroup" aria-label={`Stars for ${c.first_name}`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={en.stars === n}
                  aria-label={`${n} star${n > 1 ? "s" : ""}`}
                  onClick={() => set(c.job_worker_id, { stars: n })}
                  className={`flex size-11 items-center justify-center ${n <= en.stars ? "text-[var(--c-gold)]" : "text-[var(--c-faint)] opacity-60"}`}
                >
                  <StarMark filled={n <= en.stars} size={34} />
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {TAGS.map((t) => {
                const on = en.tags.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set(c.job_worker_id, { tags: on ? en.tags.filter((x) => x !== t) : [...en.tags, t] })}
                    className={`min-h-11 rounded-full border px-4 text-[14px] font-semibold ${on ? "border-[var(--c-text)] bg-[var(--c-text)] text-[var(--c-bg,#fff)]" : "border-[var(--c-border)] text-[var(--c-text)]"}`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
            <textarea
              aria-label={`Comment about ${c.first_name} (optional)`}
              rows={2}
              value={en.comment}
              onChange={(e) => set(c.job_worker_id, { comment: e.target.value })}
              placeholder="Anything to add? (optional)"
              className="input"
            />
          </fieldset>
        );
      })}
      <div className="field !mb-0">
        <label className="label" htmlFor="tip">Tip (optional)</label>
        <input id="tip" inputMode="decimal" value={tip} onChange={(e) => setTip(e.target.value)} placeholder="$0" className="input h-[52px]" />
        <p className="mt-1 text-[13px] text-[var(--c-muted)]">We only note it here. You pay any tip in Square.</p>
      </div>
      {error && <p role="alert" className="text-sm text-[var(--c-danger)]">{error}</p>}
      <Button type="submit" variant="primary" size="lg" className="w-full text-[17px]" disabled={pending}>
        {pending ? "Sending…" : "Send rating"}
      </Button>
    </form>
  );
}
