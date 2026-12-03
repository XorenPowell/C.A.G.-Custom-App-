"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { markAllNotificationsRead, markNotificationRead } from "@/app/actions/notifications";
import type { NotificationRow } from "@/lib/notifications";

function when(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function NotificationInbox({ rows, settingsHref }: { rows: NotificationRow[]; settingsHref: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const unread = rows.filter((r) => !r.read_at).length;

  function open(r: NotificationRow) {
    start(async () => {
      if (!r.read_at) {
        const res = await markNotificationRead(r.id);
        if (res.error) {
          setError(res.error);
          return;
        }
      }
      if (r.link) router.push(r.link);
      else router.refresh();
    });
  }

  function readAll() {
    start(async () => {
      const res = await markAllNotificationsRead();
      if (res.error) setError(res.error);
      else router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="btn btn-sm min-h-11" disabled={pending || unread === 0} onClick={readAll}>
          Mark all read
        </button>
        <a href={settingsHref} className="btn btn-sm flex min-h-11 items-center">
          Settings
        </a>
      </div>
      {error && (
        <p role="alert" className="font-semibold text-[var(--color-danger)]">
          {error}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="ui-card p-4 text-[var(--c-muted)]">Nothing yet. We will tell you here when something changes.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                onClick={() => open(r)}
                disabled={pending}
                className="ui-card flex min-h-11 w-full items-start gap-3 p-4 text-left"
              >
                <span
                  aria-hidden="true"
                  className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${r.read_at ? "bg-transparent" : "bg-[var(--color-danger)]"}`}
                />
                <span className="min-w-0 flex-1">
                  <span className={`block text-[var(--c-text)] ${r.read_at ? "" : "font-semibold"}`}>{r.title}</span>
                  {r.body && <span className="mt-0.5 block text-sm text-[var(--c-muted)]">{r.body}</span>}
                  <span className="mt-1 block text-xs text-[var(--c-muted)]">
                    {r.read_at ? "" : "Unread · "}
                    {when(r.created_at)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
