"use client";

import { useCallback, useEffect, useState } from "react";

type Status = {
  configured: boolean;
  subscribed: boolean;
  vapidPublicKey: string | null;
};

function urlBase64ToUint8Array(base64: string): BufferSource {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

export function PushSettings() {
  const [status, setStatus] = useState<Status | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [supported, setSupported] = useState(true);
  const [permission, setPermission] = useState<NotificationPermission | "unknown">("unknown");

  const refresh = useCallback(async () => {
    const res = await fetch("/api/push/status", { credentials: "same-origin" });
    if (!res.ok) {
      setMessage(
        res.status === 401
          ? "Please sign in to manage notifications."
          : "Notifications are not available on this lodge.",
      );
      setStatus(null);
      return;
    }
    const data = (await res.json()) as Status;
    setStatus(data);
  }, []);

  useEffect(() => {
    const ok =
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window;
    setSupported(ok);
    if (ok) setPermission(Notification.permission);
    void refresh();
  }, [refresh]);

  async function enable() {
    if (!status?.vapidPublicKey) {
      setMessage("This lodge is not set up for notifications yet.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        setMessage(
          "Notifications are blocked in the browser. You can turn them on in the site settings for this page.",
        );
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(status.vapidPublicKey),
      });
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) throw new Error("Could not save this device.");
      setMessage("This device will receive lodge notices.");
      await refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not enable notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setMessage("");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      const endpoint = sub?.endpoint;
      if (sub) await sub.unsubscribe();
      await fetch("/api/push/subscribe", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
      setMessage("Notifications are off on this device.");
      await refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not turn notifications off.");
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/push/test", {
        method: "POST",
        credentials: "same-origin",
      });
      const data = (await res.json()) as { error?: string; sent?: number };
      if (!res.ok) {
        setMessage(data.error || "Test could not be sent.");
        return;
      }
      if (!data.sent) {
        setMessage("No test was sent. Enable notifications on this device first.");
        return;
      }
      setMessage("A test notice was sent to your devices.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Test could not be sent.");
    } finally {
      setBusy(false);
    }
  }

  if (!supported) {
    return (
      <article className="card">
        <p>
          This browser doesn&apos;t support push notifications. On iPhone, install the app first
          (Safari, iOS 16.4 or later), then open it from your home screen.
        </p>
      </article>
    );
  }

  return (
    <div className="list">
      <article className="card">
        <p>
          {status?.subscribed
            ? "Notifications are on for this signed-in account on at least one device."
            : "Notifications are off. You choose whether this device receives them."}
        </p>
        {permission === "denied" ? (
          <p className="muted">
            The browser is blocking notifications for this site. Open the site settings in your
            browser to allow them.
          </p>
        ) : null}
        {!status?.configured ? (
          <p className="muted">This lodge doesn&apos;t have notification delivery configured yet.</p>
        ) : null}
        <div className="push-actions">
          <button
            type="button"
            className="btn-submit"
            disabled={busy || !status?.configured}
            onClick={enable}
          >
            Enable on this device
          </button>
          <button type="button" className="btn-submit" disabled={busy} onClick={disable}>
            Turn off
          </button>
          <button
            type="button"
            className="btn-submit"
            disabled={busy || !status?.configured || !status?.subscribed}
            onClick={sendTest}
          >
            Send me a test
          </button>
        </div>
        {message ? (
          <p className="flash" style={{ marginTop: "0.75rem" }}>
            {message}
          </p>
        ) : null}
      </article>
    </div>
  );
}
