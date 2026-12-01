/**
 * Display-only petition copy. Field `name`s stay as the API expects them.
 */
import type { PetitionField, PetitionFormConfig } from "@/lib/petition";

export type FieldOverlay = { label?: string; help?: string };

export type PetitionOverlays = {
  instructions?: string;
  pdfIntro?: string;
  pdfButton?: string;
  feeNote?: string;
  eligibility?: string;
  submitLabel?: string;
  confirmation?: string;
  fields?: Record<string, FieldOverlay>;
};

export const DEFAULT_ELIGIBILITY = [
  "Submit the Petition (PDF or online).",
  "Pay the petition fee.",
  "Investigating committee meets with you.",
  "The lodge ballots on your petition.",
  "If elected: Entered Apprentice → Fellowcraft → Master Mason.",
];

export function parsePetitionOverlays(raw: string | null | undefined): PetitionOverlays {
  if (!raw?.trim()) return {};
  try {
    const value = JSON.parse(raw) as PetitionOverlays;
    if (!value || typeof value !== "object") return {};
    const fields: Record<string, FieldOverlay> = {};
    for (const [name, overlay] of Object.entries(value.fields ?? {})) {
      if (!/^[a-z0-9_]+$/i.test(name) || !overlay || typeof overlay !== "object") continue;
      const label = typeof overlay.label === "string" ? overlay.label.trim().slice(0, 240) : "";
      const help = typeof overlay.help === "string" ? overlay.help.trim().slice(0, 500) : "";
      if (label || help) fields[name] = { ...(label ? { label } : {}), ...(help ? { help } : {}) };
    }
    const text = (key: keyof PetitionOverlays) =>
      typeof value[key] === "string" ? (value[key] as string).trim().slice(0, 2000) : "";
    return {
      instructions: text("instructions"),
      pdfIntro: text("pdfIntro"),
      pdfButton: text("pdfButton"),
      feeNote: text("feeNote"),
      eligibility: text("eligibility"),
      submitLabel: text("submitLabel").slice(0, 80),
      confirmation: text("confirmation"),
      fields,
    };
  } catch {
    return {};
  }
}

export function eligibilityLines(raw: string | undefined): string[] {
  const lines = (raw ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length ? lines : DEFAULT_ELIGIBILITY;
}

/** Copy label and help for display. The field name is unchanged. */
export function overlayField(field: PetitionField, overlays: PetitionOverlays): PetitionField {
  const overlay = overlays.fields?.[field.name];
  if (!overlay) return field;
  return {
    ...field,
    label: overlay.label || field.label,
    help: overlay.help ?? field.help,
    name: field.name,
  };
}

export function overlayForm(form: PetitionFormConfig, overlays: PetitionOverlays): PetitionFormConfig {
  return {
    ...form,
    sections: form.sections.map((section) => ({
      ...section,
      fields: section.fields.map((field) => overlayField(field, overlays)),
    })),
  };
}

export function fieldNames(form: PetitionFormConfig): string[] {
  return form.sections.flatMap((section) => section.fields.map((field) => field.name));
}
