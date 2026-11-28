"use client";

import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import Link from "next/link";

function LoginForm() {
  const params = useSearchParams();
  const callbackUrl = params.get("callbackUrl") || "/portal";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const res = await signIn("credentials", {
      email,
      password,
      callbackUrl,
      redirect: false,
    });
    if (res?.error) {
      setError("Login failed. Check your email and password.");
      return;
    }
    window.location.href = callbackUrl;
  }

  return (
    <div className="wrap section" style={{ maxWidth: 480 }}>
      <h1>Member login</h1>
      <p className="muted">
        Use the email on the lodge roster and the password from your reset link.
        Officers can send a new link from the portal roster.
      </p>
      {error && <div className="flash">{error}</div>}
      <form className="stack" onSubmit={onSubmit}>
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="username"
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
          />
        </label>
        <button type="submit">Sign in</button>
      </form>
      <p className="muted tiny" style={{ marginTop: "1rem" }}>
        Need access? Ask an officer to send a password reset from{" "}
        <Link href="/portal/roster">Roster</Link>, or{" "}
        <Link href="/visit#contact">contact the lodge</Link>.
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
