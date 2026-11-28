import path from "path";
import { PDFDocument } from "pdf-lib";

/** Official Iowa Form 8 AcroForm field names. */
export const IOWA_FORM_8_PDF_FIELDS = {
  lodgeName: "To the officers and members of",
  lodgeNumber: "Lodge No",
  lodgeCity: "Accepted Masons at",
  feeEnclosed: "Fee Enclosed",
} as const;

/**
 * Form 8 already prints "Lodge No." after the name blank, so
 * "Example Lodge" becomes "Example".
 */
export function lodgeNameForForm8(name: string): string {
  return name.replace(/\s+Lodge$/i, "").trim();
}

/** Dollar amount for the Form 8 "Fee Enclosed $" blank. */
export function feeEnclosedText(cents?: number | null): string | null {
  if (cents == null || !Number.isFinite(cents) || cents <= 0) return null;
  const dollars = cents / 100;
  if (Number.isInteger(dollars)) return String(dollars);
  return dollars.toFixed(2);
}

export type PetitionPdfFillInput = {
  lodgeName: string;
  lodgeNumber: string;
  lodgeCity: string;
  feeCents?: number | null;
};

function setTextField(
  form: ReturnType<PDFDocument["getForm"]>,
  fieldName: string,
  value: string | null | undefined,
): boolean {
  const text = (value ?? "").trim();
  if (!text) return false;
  try {
    form.getTextField(fieldName).setText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Pre-fill lodge name, number, city, and fee on a fillable petition PDF
 * (Iowa Official Form No. 8). Other fields stay fillable. If the template
 * has no matching fields, the original bytes are returned unchanged.
 */
export async function fillPetitionPdf(
  template: Uint8Array,
  input: PetitionPdfFillInput,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(template, { ignoreEncryption: true });
  let form: ReturnType<PDFDocument["getForm"]>;
  try {
    form = doc.getForm();
  } catch {
    return template;
  }

  const wrote = [
    setTextField(form, IOWA_FORM_8_PDF_FIELDS.lodgeName, lodgeNameForForm8(input.lodgeName)),
    setTextField(form, IOWA_FORM_8_PDF_FIELDS.lodgeNumber, input.lodgeNumber),
    setTextField(form, IOWA_FORM_8_PDF_FIELDS.lodgeCity, input.lodgeCity),
    setTextField(form, IOWA_FORM_8_PDF_FIELDS.feeEnclosed, feeEnclosedText(input.feeCents ?? null)),
  ].some(Boolean);

  if (!wrote) return template;

  try {
    form.updateFieldAppearances();
  } catch {
    // Appearances may still be generated on save.
  }
  return await doc.save({ updateFieldAppearances: true });
}


/** Only official templates under public/forms/ may be filled and served. */
export function safePetitionTemplatePath(pdfPath: string, cwd = process.cwd()): string | null {
  const raw = (pdfPath || "").trim();
  if (!raw.startsWith("/forms/") || raw.includes("\\") || raw.includes("..")) {
    return null;
  }
  if (!/\.pdf$/i.test(raw)) return null;
  const publicRoot = path.resolve(cwd, "public");
  const dest = path.resolve(publicRoot, raw.replace(/^\//, ""));
  const prefix = publicRoot.endsWith(path.sep) ? publicRoot : publicRoot + path.sep;
  if (!dest.startsWith(prefix)) return null;
  return dest;
}

export function petitionDownloadName(name?: string | null): string {
  const fallback = "Petition-for-the-Degrees-of-Masonry.pdf";
  let base = path.basename((name || fallback).trim() || fallback);
  base = base.replace(/[^\w.\-()+ ]+/g, "_");
  if (!base.toLowerCase().endsWith(".pdf")) base += ".pdf";
  return base;
}
