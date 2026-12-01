"use client";

import { useState } from "react";
import { saveRegionDraft } from "@/lib/site-draft-actions";
import type { PetitionFormConfig } from "@/lib/petition";
import { parsePetitionOverlays, type PetitionOverlays } from "@/lib/petition-overlays";

export function PetitionOverlayEditor({
  form,
  initial,
}: {
  form: PetitionFormConfig;
  initial: string;
}) {
  const [draft, setDraft] = useState<PetitionOverlays>(() => parsePetitionOverlays(initial));
  const fields = form.sections.flatMap((section) => section.fields);
  function setText(key: keyof PetitionOverlays, value: string) {
    setDraft((current) => ({ ...current, [key]: value }));
  }
  function setField(name: string, key: "label" | "help", value: string) {
    setDraft((current) => ({
      ...current,
      fields: { ...current.fields, [name]: { ...current.fields?.[name], [key]: value } },
    }));
  }
  return (
    <form className="stack masonry-form" action={saveRegionDraft}>
      <input type="hidden" name="regionKey" value="join:petitionOverlays" />
      <input type="hidden" name="returnTo" value="/join" />
      <input type="hidden" name="baseBody" value={initial} />
      <input type="hidden" name="body" value={JSON.stringify(draft)} />
      <h2>Petition wording</h2>
      <p className="tiny">Saved as a draft. Field names sent to the lodge do not change.</p>
      <label>
        Instructions
        <textarea rows={4} value={draft.instructions ?? ""} onChange={(e) => setText("instructions", e.target.value)} />
      </label>
      <label>
        PDF introduction
        <textarea rows={3} value={draft.pdfIntro ?? ""} onChange={(e) => setText("pdfIntro", e.target.value)} />
      </label>
      <label>
        PDF button
        <input value={draft.pdfButton ?? ""} onChange={(e) => setText("pdfButton", e.target.value)} />
      </label>
      <label>
        Fee note
        <textarea rows={3} value={draft.feeNote ?? ""} onChange={(e) => setText("feeNote", e.target.value)} />
      </label>
      <label>
        Eligibility steps, one per line
        <textarea rows={5} value={draft.eligibility ?? ""} onChange={(e) => setText("eligibility", e.target.value)} />
      </label>
      <label>
        Submit button
        <input value={draft.submitLabel ?? ""} onChange={(e) => setText("submitLabel", e.target.value)} />
      </label>
      <label>
        Confirmation after submit
        <textarea rows={3} value={draft.confirmation ?? ""} onChange={(e) => setText("confirmation", e.target.value)} />
      </label>
      {fields.map((field) => (
        <fieldset key={field.name}>
          <legend>{field.name}</legend>
          <label>
            Label
            <input
              value={draft.fields?.[field.name]?.label ?? field.label}
              onChange={(e) => setField(field.name, "label", e.target.value)}
            />
          </label>
          <label>
            Help
            <input
              value={draft.fields?.[field.name]?.help ?? field.help ?? ""}
              onChange={(e) => setField(field.name, "help", e.target.value)}
            />
          </label>
        </fieldset>
      ))}
      <button type="submit">Save petition wording as draft</button>
    </form>
  );
}
