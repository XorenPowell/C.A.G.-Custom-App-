"use client";

import { useEffect, useState, useTransition } from "react";
import { deletePushSubscription, savePushSubscription } from "@/app/actions/notifications";

type State = "loading" | "unsupported" | "ios-install" | "blocked" | "off" | "on";

function keyToBytes(b64: string) {
  const raw = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function toB64(buf: ArrayBuffer | null) {
  return buf ? btoa(String.fromCharCode(...new Uint8Array(buf))) : "";
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/** Turns push notifications on or off for this device. */
export default function PushToggle() {
  const [state, setState] = useState<State>("loading");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();

  useEffect(() => {
    (async () => {
      const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (ios && !standalone) return setState("ios-install");
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
        return setState("unsupported");
      if (Notification.permission === "denied") return setState("blocked");
      const sub = await currentSubscription();
      setState(sub && Notification.permission === "granted" ? "on" : "off");
    })();
  }, []);

  function enable() {
    setError(null);
    start(async () => {
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!key) return setError("Push is not set up yet.");
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "blocked" : "off");
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(key) }));
        const res = await savePushSubscription(
          sub.endpoint,
          toB64(sub.getKey("p256dh")),
          toB64(sub.getKey("auth")),
          navigator.userAgent,
        );
        if (res.error) return setError(`Could not turn on notifications: ${res.error}`);
        setState("on");
      } catch {
        setError("Could not turn on notifications on this device.");
      }
    });
  }

  function disable() {
    setError(null);
    start(async () => {
      const sub = await currentSubscription();
      if (sub) {
        await deletePushSubscription(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    });
  }

  const note: Partial<Record<State, string>> = {
    unsupported: "This browser can't show notifications.",
    blocked: "Notifications are blocked for this site. Allow them in your browser settings, then come back.",
    "ios-install": "Add this app to your Home Screen first (Share, then Add to Home Screen), then open it from there to turn on notifications.",
  };

  return (
    <section className="ui-card p-4">
      <p className="font-semibold text-[var(--c-text)]">Notifications on this device</p>
      {note[state] && <p className="mt-0.5 text-sm text-[var(--c-muted)]">{note[state]}</p>}
      {state === "on" && <p className="mt-0.5 text-sm text-[var(--c-muted)]">On for this device.</p>}
      {error && (
        <p role="alert" className="mt-1 text-sm font-semibold text-[var(--color-danger)]">
          {error}
        </p>
      )}
      {(state === "off" || state === "on") && (
        <button
          type="button"
          disabled={busy}
          onClick={state === "on" ? disable : enable}
          className={`btn mt-2 min-h-11 ${state === "on" ? "" : "btn-primary"}`}
        >
          {state === "on" ? "Turn off on this device" : "Enable notifications on this device"}
        </button>
      )}
    </section>
  );
}
