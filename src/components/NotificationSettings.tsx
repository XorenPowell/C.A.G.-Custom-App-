"use client";

import { useState, useTransition } from "react";
import { sendTestNotification, setNotificationPref, setNotificationPrefs } from "@/app/actions/notifications";
import type { NotificationSetting } from "@/lib/notifications";
import PushToggle from "@/components/PushToggle";

type Channel = "in_app" | "send_text" | "send_email" | "send_push";

const COLS: { key: Channel; label: string }[] = [
  { key: "in_app", label: "In app" },
  { key: "send_text", label: "Text" },
  { key: "send_email", label: "Email" },
  { key: "send_push", label: "Push" },
];

/**
 * Per-device push control, a master switch per channel, then one row per kind
 * of notification. Locked kinds can't be switched off. Each switch saves as
 * you flip it.
 */
export default function NotificationSettings({ settings }: { settings: NotificationSetting[] }) {
  const [rows, setRows] = useState(settings);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [, start] = useTransition();

  const editable = rows.filter((r) => !r.locked);

  function flip(kind: string, channel: Channel) {
    const prev = rows;
    const row = rows.find((r) => r.kind === kind);
    if (!row || row.locked) return;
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

  function setAll(channel: Channel, on: boolean) {
    const prev = rows;
    const next = rows.map((r) => (r.locked ? r : { ...r, [channel]: on }));
    setRows(next);
    setError(null);
    start(async () => {
      const res = await setNotificationPrefs(next.filter((r) => !r.locked));
      if (res.error) {
        setRows(prev);
        setError(`Could not save that: ${res.error}`);
      }
    });
  }

  function test() {
    setError(null);
    setMessage(null);
    start(async () => {
      const res = await sendTestNotification();
      if (res.error) setError(`Could not send the test: ${res.error}`);
      else setMessage("Test sent. It should arrive in a moment.");
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <PushToggle />

      <section className="ui-card p-4">
        <p className="font-semibold text-[var(--c-text)]">All notifications</p>
        <div className="mt-1 flex flex-wrap gap-x-5">
          {COLS.map((c) => (
            <label key={c.key} className="flex min-h-11 items-center gap-2 text-[15px] text-[var(--c-text)]">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={editable.length > 0 && editable.every((r) => r[c.key])}
                disabled={editable.length === 0}
                onChange={(e) => setAll(c.key, e.target.checked)}
              />
              {c.label}
            </label>
          ))}
        </div>
        <p className="muted mt-1 text-sm">
          Texts only go out once you turn on{" "}
          <a href="/account/sms" className="font-semibold text-[var(--c-text)] underline">
            Text messages
          </a>{" "}
          in your account.
        </p>
        <button type="button" className="btn mt-2 min-h-11" onClick={test}>
          Send me a test notification
        </button>
        {message && <p className="mt-1 text-sm text-[var(--c-muted)]">{message}</p>}
      </section>

      {error && (
        <p role="alert" className="font-semibold text-[var(--color-danger)]">
          {error}
        </p>
      )}
      {rows.map((r) => (
        <section key={r.kind} className="ui-card p-4">
          <p className="font-semibold text-[var(--c-text)]">
            {r.label}
            {r.locked && (
              <span className="ml-2 text-xs font-normal text-[var(--c-muted)]">
                <span aria-hidden>🔒</span> Always on
              </span>
            )}
          </p>
          {r.description && <p className="mt-0.5 text-sm text-[var(--c-muted)]">{r.description}</p>}
          <div className="mt-2 flex flex-wrap gap-x-5">
            {COLS.map((c) => (
              <label key={c.key} className="flex min-h-11 items-center gap-2 text-[15px] text-[var(--c-text)]">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={r.locked ? true : r[c.key]}
                  disabled={r.locked}
                  onChange={() => flip(r.kind, c.key)}
                />
                {c.label}
              </label>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
