"use client";

import { FormEvent, useMemo, useState, type ChangeEvent } from "react";
import { TurnstileWidget, resetTurnstile } from "@/components/TurnstileWidget";
import type { PetitionField, PetitionFormConfig } from "@/lib/petition";
import { overlayField, type PetitionOverlays } from "@/lib/petition-overlays";

type Prefills = {
  lodgeName: string;
  lodgeNumber: string;
  lodgeCity: string;
  lodgeState: string;
};

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function defaultValue(field: PetitionField, prefills: Prefills): string {
  if (field.name === "fee_enclosed") {
    return "0";
  }
  switch (field.prefill) {
    case "lodgeName":
      return prefills.lodgeName;
    case "lodgeNumber":
      return prefills.lodgeNumber;
    case "lodgeCity":
      return prefills.lodgeCity;
    case "lodgeState":
      return prefills.lodgeState;
    case "today":
      return todayISO();
    default:
      return "";
  }
}

function visible(field: PetitionField, values: Record<string, string>) {
  if (!field.showWhen) return true;
  return (values[field.showWhen.field] || "") === field.showWhen.equals;
}

export function PetitionForm({
  form,
  prefills,
  turnstileSiteKey = "",
  overlays = {},
  submitLabel = "Submit petition",
  confirmation = "",
}: {
  form: PetitionFormConfig;
  prefills: Prefills;
  turnstileSiteKey?: string;
  overlays?: PetitionOverlays;
  submitLabel?: string;
  confirmation?: string;
}) {
  const initial = useMemo(() => {
    const v: Record<string, string> = {};
    for (const s of form.sections) {
      for (const f of s.fields) {
        const d = defaultValue(f, prefills);
        if (d) v[f.name] = d;
      }
    }
    return v;
  }, [form, prefills]);

  const [values, setValues] = useState<Record<string, string>>(initial);
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const captchaRequired = Boolean(turnstileSiteKey);

  function setField(name: string, value: string) {
    setValues((prev) => ({ ...prev, [name]: value }));
  }

  async function onSubmit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setErr(false);
    setStatus("Submitting petition…");
    const el = ev.currentTarget;
    if (captchaRequired && !token) {
      setErr(true);
      setStatus("Please complete the security check.");
      return;
    }
    setBusy(true);
    try {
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
        setToken(null);
        resetTurnstile();
      }

      const fd = new FormData(el);
      fd.set("form_id", form.id);
      fd.delete("cf-turnstile-response");
      if (ticket) fd.set("contact_ticket", ticket);
      if (fd.get("affirm") === "on") fd.set("affirm", "yes");

      const res = await fetch("/api/petition", {
        method: "POST",
        body: fd,
        headers: { Accept: "application/json" },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        gv?: string;
        checkoutUrl?: string;
        feeStatus?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Submit failed");
      }
      if (data.checkoutUrl) {
        setStatus("Petition saved — redirecting to secure card checkout…");
        window.location.href = data.checkoutUrl;
        return;
      }
      el.reset();
      setValues(initial);
      setToken(null);
      resetTurnstile();
      const gvNote =
        data.gv === "synced"
          ? " Also queued to Grand View."
          : data.gv === "pending_api"
            ? " LodgeWare has it; Grand View sync will run when API credentials are live."
            : "";
      const feeNote =
        data.feeStatus === "pay_later"
          ? " Petition fee can be paid to the lodge later."
          : "";
      setStatus(
        confirmation.trim()
          ? confirmation.trim()
          : `Got it — your petition is with the lodge.${gvNote}${feeNote} Recommenders and investigating committee are completed by the lodge.`,
      );
    } catch (e) {
      setErr(true);
      setStatus(e instanceof Error ? e.message : "Could not submit — try again.");
      setToken(null);
      resetTurnstile();
    } finally {
      setBusy(false);
    }
  }

  function renderField(raw: PetitionField) {
    const field = overlayField(raw, overlays);
    if (!visible(field, values)) return null;
    const common = {
      name: field.name,
      required: Boolean(field.required),
      maxLength: field.maxLength,
      placeholder: field.placeholder,
      value: values[field.name] ?? "",
      onChange: (
        e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
      ) => setField(field.name, e.target.value),
    };

    if (field.type === "checkbox") {
      return (
        <div key={field.name} className="petition-affirm-block">
          {field.name === "affirm" && form.affirmation && (
            <p className="petition-affirm muted tiny">{form.affirmation}</p>
          )}
          <label className="check-row">
            <input
              type="checkbox"
              name={field.name}
              required={field.required}
              checked={(values[field.name] || "") === "yes"}
              onChange={(e) =>
                setField(field.name, e.target.checked ? "yes" : "")
              }
            />
            <span>{field.label}</span>
          </label>
        </div>
      );
    }

    if (field.type === "yesno") {
      return (
        <label key={field.name}>
          <span className="field-label">{field.label}</span>
          <select {...common} required={field.required}>
            <option value="">Select…</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </label>
      );
    }

    if (field.type === "textarea") {
      return (
        <label key={field.name}>
          <span className="field-label">{field.label}</span>
          <textarea {...common} rows={field.rows ?? 3} />
          {field.help && <span className="muted tiny field-help">{field.help}</span>}
        </label>
      );
    }

    const inputType =
      field.type === "email" || field.type === "tel" || field.type === "date"
        ? field.type
        : "text";

    return (
      <label key={field.name}>
        <span className="field-label">{field.label}</span>
        <input type={inputType} {...common} autoComplete="off" />
        {field.help && <span className="muted tiny field-help">{field.help}</span>}
      </label>
    );
  }

  return (
    <form className="stack contact-form petition-form" onSubmit={onSubmit} noValidate>
      <label className="hp" aria-hidden="true">
        Company website
        <input type="text" name="company_url" tabIndex={-1} autoComplete="off" />
      </label>

      {form.intro && <p className="muted">{form.intro}</p>}

      {form.sections.map((section) => (
        <fieldset key={section.id} className="petition-section">
          <legend>{section.title}</legend>
          {section.description && (
            <p className="muted tiny" style={{ marginTop: 0 }}>
              {section.description}
            </p>
          )}
          <div className="petition-fields">
            {section.fields.map((f) => renderField(f))}
          </div>
        </fieldset>
      ))}

      <TurnstileWidget siteKey={turnstileSiteKey} onToken={setToken} className="turnstile-wrap" />

      <button type="submit" disabled={busy || (captchaRequired && !token)}>
        {busy ? "Submitting…" : submitLabel || "Submit petition"}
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
