"use client";

import { useState, useTransition } from "react";
import { setNotificationPref } from "@/app/actions/notifications";
import type { NotificationSetting } from "@/lib/notifications";

type Channel = "in_app" | "send_text" | "send_email";

/**
 * One row per kind of notification with In app, Text and Email switches.
 * Push shows as coming later. Each switch saves as you flip it.
 */
export default function NotificationSettings({ settings }: { settings: NotificationSetting[] }) {
  const [rows, setRows] = useState(settings);
  const [error, setError] = useState<string | null>(null);
  const [, start] = useTransition();

  function flip(kind: string, channel: Channel) {
    const prev = rows;
    const row = rows.find((r) => r.kind === kind);
    if (!row) return;
    const next = { ...row, [channel]: !row[channel] };
    setRows(rows.map((r) => (r.kind === kind ? next : r)));
    setError(null);
    start(async () => {
      const res = await setNotificationPref(kind, next.in_app, next.send_text, next.send_email, next.send_push);
      if (res.error) {
        setRows(prev);
        setError(`Could not save that: ${res.error}`);
      }
    });
  }

  const cols: { key: Channel; label: string }[] = [
    { key: "in_app", label: "In app" },
    { key: "send_text", label: "Text" },
    { key: "send_email", label: "Email" },
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="muted text-sm">
        Texts only go out once you turn on{" "}
        <a href="/account/sms" className="font-semibold text-[var(--c-text)] underline">
          Text messages
        </a>{" "}
        in your account.
      </p>
      {error && (
        <p role="alert" className="font-semibold text-[var(--color-danger)]">
          {error}
        </p>
      )}
      {rows.map((r) => (
        <section key={r.kind} className="ui-card p-4">
          <p className="font-semibold text-[var(--c-text)]">{r.label}</p>
          {r.description && <p className="mt-0.5 text-sm text-[var(--c-muted)]">{r.description}</p>}
          <div className="mt-2 flex flex-wrap gap-x-5">
            {cols.map((c) => (
              <label key={c.key} className="flex min-h-11 items-center gap-2 text-[15px] text-[var(--c-text)]">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={r[c.key]}
                  onChange={() => flip(r.kind, c.key)}
                />
                {c.label}
              </label>
            ))}
            <label className="flex min-h-11 items-center gap-2 text-[15px] text-[var(--c-muted)]">
              <input type="checkbox" className="h-5 w-5" disabled checked={false} readOnly />
              Push <span className="text-xs">(Coming with the app)</span>
            </label>
          </div>
        </section>
      ))}
    </div>
  );
}
