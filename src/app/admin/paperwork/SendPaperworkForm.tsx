"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { sendPaperwork } from "@/app/actions/paperwork";

export type Account = { id: string; full_name: string; role: string };

const ROLE_LABELS: Record<string, string> = {
  customer: "Customer",
  worker: "Worker",
  dispatcher: "Dispatcher",
};

/** Picks an account, a title and a PDF, and sends it. The server checks everything again. */
export default function SendPaperworkForm({ accounts }: { accounts: Account[] }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  function send(formData: FormData) {
    setError(null);
    setDone(false);
    startTransition(async () => {
      const result = await sendPaperwork(formData);
      if (result.error) {
        setError(result.error);
        return;
      }
      formRef.current?.reset();
      setDone(true);
      router.refresh();
    });
  }

  return (
    <form ref={formRef} action={send} className="space-y-3">
      <div className="field">
        <label className="label" htmlFor="profile_id">Send to</label>
        <select id="profile_id" name="profile_id" required className="select" defaultValue="">
          <option value="" disabled>Choose an account</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.full_name} ({ROLE_LABELS[a.role] ?? a.role})
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="label" htmlFor="title">Title</label>
        <input id="title" name="title" required className="input" placeholder="For example, Independent contractor agreement" />
      </div>
      <div className="field">
        <label className="label" htmlFor="file">PDF file (10 MB max)</label>
        <input id="file" name="file" type="file" accept="application/pdf" required className="text-sm" />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>
      ) : null}
      {done ? <p className="text-sm">Sent.</p> : null}
      <button type="submit" className="btn btn-primary w-full" disabled={pending}>
        {pending ? "Sending..." : "Send"}
      </button>
    </form>
  );
}
