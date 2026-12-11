"use client";

import { useState, useTransition } from "react";
import { syncCatalogNow, type SyncResult } from "./actions";

export default function SyncButton() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SyncResult | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        className="btn"
        disabled={pending}
        onClick={() => start(async () => setResult(await syncCatalogNow()))}
      >
        {pending ? "Syncing…" : "Sync now"}
      </button>
      {result?.error && (
        <p role="alert" className="text-xs text-[var(--color-danger)]">{result.error}</p>
      )}
      {result?.ok && <p role="status" className="muted text-xs">{result.ok}</p>}
    </div>
  );
}
