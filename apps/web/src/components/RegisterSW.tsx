"use client";

import { useEffect } from "react";

export function RegisterSW() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        // Pick up new SW after deploys without waiting for tab close
        reg.update().catch(() => {});
      })
      .catch(() => {});
  }, []);
  return null;
}
