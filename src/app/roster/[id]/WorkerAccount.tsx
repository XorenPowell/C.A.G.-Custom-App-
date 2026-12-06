"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createWorkerAccount } from "./actions";

/** Local Admin: create the login for this roster entry, by its POC phone. */
export default function WorkerAccount({
  entityId,
  pocPhone,
  pocEmail,
}: {
  entityId: string;
  pocPhone: string | null;
  pocEmail: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  return (
    <div className="text-sm">
      <p className="mb-2">
        No login yet. The login uses the POC phone{pocPhone ? ` (${pocPhone})` : " (none yet)"} and POC
        email{pocEmail ? ` (${pocEmail})` : " (none yet)"}. Either one works to sign in; add one in Edit if both are empty.
      </p>
      <button
        type="button"
        className="btn btn-sm btn-primary"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            setOk(null);
            const res = await createWorkerAccount(entityId);
            if (res.error) {
              setError(res.error);
              return;
            }
            setOk(res.ok ?? null);
            router.refresh();
          })
        }
      >
        Create worker account
      </button>
      {ok && <p className="mt-2">{ok}</p>}
      {error && (
        <p role="alert" className="mt-2 text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </div>
  );
}
