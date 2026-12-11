"use client";

import { useEffect } from "react";

/** Registers the service worker (installability and push). Renders nothing. */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
