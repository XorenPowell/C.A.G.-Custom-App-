"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { markAlertRead, markAllAlertsRead } from "@/app/actions/alerts";

/** Clears one alert, or all of them when no id is given. */
export default function AlertButton({ alertId, label }: { alertId?: string; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="shrink-0">
      <button
        type="button"
        className="btn btn-sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = alertId ? await markAlertRead(alertId) : await markAllAlertsRead();
            if (res.error) setError(res.error);
            else router.refresh();
          })
        }
      >
        {label}
      </button>
      {error && (
        <span role="alert" className="block text-xs text-[var(--color-danger)]">
          {error}
        </span>
      )}
    </span>
  );
}
