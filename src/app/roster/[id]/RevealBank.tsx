"use client";

import { useState, useTransition } from "react";
import { revealPayoutAccount, type RevealedAccount } from "@/app/actions/worker-money";

/** Local Admin: shows the full bank numbers on demand. Every reveal is logged. */
export default function RevealBank({ methodId }: { methodId: string }) {
  const [shown, setShown] = useState<RevealedAccount | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (shown) {
    return (
      <div className="mt-2 flex flex-col gap-1 rounded-lg border border-[var(--c-border)] p-3 text-sm">
        <span>
          Account: <strong className="font-mono">{shown.account ?? "not saved"}</strong>
        </span>
        <span>
          Routing: <strong className="font-mono">{shown.routing ?? "not saved"}</strong>
        </span>
        <button type="button" className="btn btn-sm mt-1 self-start" onClick={() => setShown(null)}>
          Hide
        </button>
      </div>
    );
  }
  return (
    <div className="mt-2">
      <button
        type="button"
        className="btn btn-sm min-h-11"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await revealPayoutAccount(methodId);
            if (res.ok) setShown(res.data);
            else setError(res.error);
          })
        }
      >
        {pending ? "Opening…" : "Show full bank numbers"}
      </button>
      <p className="muted mt-1 text-xs">Each time you open them it is logged.</p>
      {error && (
        <p role="alert" className="mt-1 text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
