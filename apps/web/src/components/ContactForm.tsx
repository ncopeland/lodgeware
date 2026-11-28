"use client";

import { FormEvent, useState } from "react";
import { TurnstileWidget, resetTurnstile } from "@/components/TurnstileWidget";
import { AttachmentField } from "@/components/AttachmentField";

export function ContactForm({ turnstileSiteKey = "" }: { turnstileSiteKey?: string }) {
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("");
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const captchaRequired = Boolean(turnstileSiteKey);
  const hadFiles = files.length > 0;

  async function onSubmit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setErr(false);
    setStatus(
      files.length ? "Checking security, then uploading…" : "Sending…"
    );
    const form = ev.currentTarget;
    if (captchaRequired && !token) {
      setErr(true);
      setStatus("Please complete the security check.");
      return;
    }
    setBusy(true);
    try {
      // Burn Turnstile on a tiny request first — don't wait until after
      // multipart upload finishes (token expires mid-transfer = ifiss bug).
      let ticket: string | null = null;
      if (captchaRequired && token) {
        const prep = await fetch("/api/contact/prepare", {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ "cf-turnstile-response": token }),
        });
        const prepData = (await prep.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          ticket?: string;
        };
        if (!prep.ok || !prepData.ok || !prepData.ticket) {
          throw new Error(
            prepData.error || "Security check failed — refresh and try again"
          );
        }
        ticket = prepData.ticket;
        // Token is single-use; clear UI widget for next attempt
        setToken(null);
        resetTurnstile();
      }

      setStatus(files.length ? "Uploading message & attachments…" : "Sending…");

      const fd = new FormData(form);
      fd.delete("attachments");
      for (const f of files) fd.append("attachments", f, f.name);
      fd.delete("cf-turnstile-response");
      if (ticket) fd.set("contact_ticket", ticket);

      const res = await fetch("/api/contact", {
        method: "POST",
        body: fd,
        headers: { Accept: "application/json" },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Send failed");
      }
      form.reset();
      setFiles([]);
      setToken(null);
      resetTurnstile();
      setStatus(
        hadFiles
          ? "Got it — message and attachment(s) sent to the lodge."
          : "Got it — the lodge will get back to you."
      );
    } catch (e) {
      setErr(true);
      setStatus(e instanceof Error ? e.message : "Could not send — try again.");
      setToken(null);
      resetTurnstile();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack contact-form" onSubmit={onSubmit} noValidate>
      <label className="hp" aria-hidden="true">
        Company website
        <input type="text" name="company_url" tabIndex={-1} autoComplete="off" />
      </label>

      <label>
        Name
        <input name="name" required maxLength={120} autoComplete="name" />
      </label>
      <label>
        Your email
        <input
          name="email"
          type="email"
          required
          maxLength={160}
          autoComplete="email"
        />
      </label>
      <label>
        Your phone <span className="muted tiny">(optional)</span>
        <input name="phone" type="tel" maxLength={40} autoComplete="tel" />
      </label>
      <label>
        Message
        <textarea
          name="message"
          required
          maxLength={5000}
          rows={5}
          placeholder="Questions, visit interest, or note that a petition is attached…"
        />
      </label>

      <AttachmentField
        files={files}
        onChange={setFiles}
        hint="Petition PDF, photos, or Word — drop, browse, or Ctrl+V a screenshot"
      />

      <TurnstileWidget siteKey={turnstileSiteKey} onToken={setToken} className="turnstile-wrap" />

      <button type="submit" disabled={busy || (captchaRequired && !token)}>
        {busy ? "Sending…" : "Send message"}
      </button>
      {status && (
        <p
          className={`form-status${err ? " is-err" : " is-ok"}`}
          role="status"
          aria-live="polite"
        >
          {status}
        </p>
      )}
    </form>
  );
}
