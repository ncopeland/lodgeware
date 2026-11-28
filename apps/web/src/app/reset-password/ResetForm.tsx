"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { useState } from "react";
import { signIn } from "next-auth/react";

export function ResetForm({ lodgeName }: { lodgeName: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    if (!token) {
      setError("Missing reset token.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        email?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Reset failed");
      }
      const login = await signIn("credentials", {
        email: data.email,
        password,
        redirect: false,
        callbackUrl: "/portal",
      });
      if (login?.error) {
        router.push("/login");
        return;
      }
      window.location.href = "/portal";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap section" style={{ maxWidth: 480 }}>
      <h1>Set your LodgeWare password</h1>
      <p className="muted">
        Choose a password for {lodgeName} member portal access.
      </p>
      {!token && (
        <p className="flash" role="status">
          This page needs a valid link from your reset email.
        </p>
      )}
      {error && <div className="flash">{error}</div>}
      <form className="stack" onSubmit={onSubmit}>
        <label>
          New password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
          />
        </label>
        <label>
          Confirm password
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
          />
        </label>
        <button type="submit" disabled={busy || !token}>
          {busy ? "Saving…" : "Save password & sign in"}
        </button>
      </form>
    </div>
  );
}
