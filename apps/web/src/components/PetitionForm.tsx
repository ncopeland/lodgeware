"use client";

import { FormEvent, useMemo, useState, type ChangeEvent } from "react";
import { TurnstileWidget, resetTurnstile } from "@/components/TurnstileWidget";
import { isSafeFilledPetitionPdfHref } from "@/lib/petition-pdf-link";
import type { PetitionField, PetitionFormConfig } from "@/lib/petition";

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
}: {
  form: PetitionFormConfig;
  prefills: Prefills;
  turnstileSiteKey?: string;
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
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const captchaRequired = Boolean(turnstileSiteKey);

  function setField(name: string, value: string) {
    setValues((prev) => ({ ...prev, [name]: value }));
  }

  async function onSubmit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setErr(false);
    setPdfUrl(null);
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
        pdfUrl?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Submit failed");
      }
      const filledPdf =
        typeof data.pdfUrl === "string" && isSafeFilledPetitionPdfHref(data.pdfUrl)
          ? data.pdfUrl
          : null;
      if (data.checkoutUrl) {
        setPdfUrl(filledPdf);
        setStatus(
          "Petition saved — redirecting to secure card checkout. After payment, this page links to your prefilled Form No. 8."
        );
        window.location.href = data.checkoutUrl;
        return;
      }
      setPdfUrl(filledPdf);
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
        `Got it — your petition is with the lodge.${gvNote}${feeNote} Recommenders and investigating committee are completed by the lodge.`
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

  function renderField(field: PetitionField) {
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
    const help =
      field.name === "signature" && form.id === "iowa-form-8"
        ? `${field.help ?? ""} The official Form No. 8 PDF leaves the signature line blank for you to sign by hand.`.trim()
        : field.help;

    return (
      <label key={field.name}>
        <span className="field-label">{field.label}</span>
        <input type={inputType} {...common} autoComplete="off" />
        {help && <span className="muted tiny field-help">{help}</span>}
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
        {busy ? "Submitting…" : "Submit petition"}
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
      {pdfUrl && (
        <div className="petition-pdf-result">
          <a
            className="btn btn-primary"
            href={pdfUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open your prefilled Form No. 8 (PDF)
          </a>
          <p className="muted tiny">
            Opens the official petition in a new tab. Print it and sign on the
            signature line. Form No. 8 has no electronic signature field.
          </p>
        </div>
      )}
    </form>
  );
}
