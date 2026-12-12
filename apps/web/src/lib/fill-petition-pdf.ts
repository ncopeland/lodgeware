import path from "path";
import {
  PDFDocument,
  StandardFonts,
  TextAlignment,
  type PDFFont,
  type PDFForm,
} from "pdf-lib";
import { parseMoneyToCents } from "@/lib/payments/config";

/**
 * Official Iowa Form 8 AcroForm field names.
 * The printed signature line has no widget — see FORM_8_SIGNATURE_HANDLING.
 */
export const IOWA_FORM_8_PDF_FIELDS = {
  lodgeName: "To the officers and members of",
  lodgeNumber: "Lodge No",
  lodgeCity: "Accepted Masons at",
  feeEnclosed: "Fee Enclosed",
  firstName: "Full name First",
  middleName: "Middle",
  lastName: "Last",
  dob: "Date of Birth",
  placeOfBirth: "Place of Birth",
  mailingAddress: "Mailing address",
  city: "City",
  state: "State",
  zip: "Zip",
  homePhone: "Home Phone",
  cellPhone: "Cell Phone",
  email: "Email",
  supremeBeingYes: "Do you profess a faith in a Supreme Being Yes",
  supremeBeingNo: "No",
  iowaSince: "I have resided in Iowa continuously since",
  prevCity: "I resided previously in City",
  prevState: "State_2",
  spouseName: "Wifes name 1",
  /** Full-width line under the wife's name and the minor-children blank. */
  spouseOrChildrenContinuation: "Wifes name 2",
  minorChildren: "Names and ages of minor children",
  convictionYes:
    "Have you ever been convicted of a felony or a misdemeanor other than a minor traffic offense Yes 1",
  convictionNo: "No_2",
  convictionExplain: "If yes explain the offense and when",
  /** Full-width line under the conviction explanation. */
  convictionContinuation:
    "Have you ever been convicted of a felony or a misdemeanor other than a minor traffic offense Yes 2",
  backgroundYes: "I am willing to submit to a criminal background check Yes",
  backgroundNo: "No_3",
  priorPetitionYes: "Have you ever previously petitioned a Masonic lodge Yes",
  priorPetitionNo: "No_4",
  priorLodgeName: "in",
  priorLodgeNumber: "Lodge No_2",
  priorLodgeLocation: "located at",
  priorPetitionDate: "on",
  occupation: "My occupation is",
  employer: "Employer",
  employerAddress: "Address",
  reference1: "1",
  reference2: "2",
  reference3: "3",
  date: "Date",
} as const;

/**
 * Form No. 8 prints "Signature: ________" but that line is not an AcroForm
 * field. The electronic petition still requires a typed legal name (stored
 * with the submission). This filler does not draw that name onto the page,
 * so the official line stays blank for a wet signature after printing.
 */
export const FORM_8_SIGNATURE_HANDLING = "wet-ink" as const;

export const OFFICIAL_FORM_8_PUBLIC_PATH = "/forms/Form-8-Petition-for-Membership.pdf";

/** Body text cap. Short blanks shrink below this; they do not grow past it. */
const BODY_MAX = 10;
/** Yes/No blanks are small. An X centered in the box reads as the mark. */
const MARK_MAX = 12;
/** Smallest size we will use before spilling onto a continuation line or an ellipsis. */
const MIN_SIZE = 6;
/** Horizontal cushion so autosized glyphs stay inside the widget. */
const PAD = 3;

/**
 * A few widgets start on top of the printed label ("in____", "when____").
 * A left inset keeps the answer off those letters. The value is points.
 */
const FIELD_LEFT_INSET: Partial<Record<string, number>> = {
  [IOWA_FORM_8_PDF_FIELDS.priorLodgeName]: 8,
  [IOWA_FORM_8_PDF_FIELDS.convictionExplain]: 6,
};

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

/** YYYY-MM-DD from the date input becomes M/D/YYYY so it fits the short blanks. */
export function formatPetitionDate(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return text;
  return `${Number(match[2])}/${Number(match[3])}/${match[1]}`;
}

/** Compact a phone so it fits the short Home Phone / Cell Phone blanks. */
export function phoneForForm8(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  const digits = text.replace(/\D/g, "");
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 11 && digits.startsWith("1")) {
    return `${digits.slice(1, 4)}-${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return text.replace(/\s+/g, " ");
}

export function yesNoChoice(raw: string | null | undefined): "yes" | "no" | "" {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "yes" || value === "y" || value === "true") return "yes";
  if (value === "no" || value === "n" || value === "false") return "no";
  return "";
}

/**
 * Date for the "on ____ and was rejected" blank.
 * The printed sentence already says the petition was rejected. An explicit
 * "no" is written into the blank so the form does not claim a rejection the
 * petitioner denied. "yes" and a blank answer leave the date alone.
 */
export function priorPetitionOnText(
  dateRaw: string | null | undefined,
  priorRejected: string | null | undefined,
): string {
  const date = formatPetitionDate(dateRaw) ?? "";
  if (yesNoChoice(priorRejected) === "no") {
    return date ? `${date} (not rejected)` : "(not rejected)";
  }
  return date;
}

export type PetitionPdfFillInput = {
  lodgeName: string;
  lodgeNumber: string;
  lodgeCity: string;
  feeCents?: number | null;
  /**
   * Petitioner answers from the electronic form. Omit for the blank
   * lodge-prefilled download, which only fills lodge name, number, city, and fee.
   */
  answers?: Record<string, string | null | undefined> | null;
};

export function lodgeUsesOfficialForm8(cfg: {
  preset?: string | null;
  pdfPath?: string | null;
  form?: { id?: string | null } | null;
}): boolean {
  if (cfg.preset === "iowa-form-8" || cfg.form?.id === "iowa-form-8") return true;
  const pdfPath = cfg.pdfPath ?? "";
  return (
    pdfPath === OFFICIAL_FORM_8_PUBLIC_PATH ||
    pdfPath.endsWith("/Form-8-Petition-for-Membership.pdf")
  );
}

/** Absolute path of the shipped Form 8, or null when this lodge does not use it. */
export function officialForm8TemplatePath(
  cfg: {
    preset?: string | null;
    pdfPath?: string | null;
    form?: { id?: string | null } | null;
  },
  cwd = process.cwd(),
): string | null {
  if (!lodgeUsesOfficialForm8(cfg)) return null;
  const pdfPath = cfg.pdfPath ?? "";
  const preferred = pdfPath.endsWith("Form-8-Petition-for-Membership.pdf")
    ? safePetitionTemplatePath(pdfPath, cwd)
    : null;
  return preferred ?? safePetitionTemplatePath(OFFICIAL_FORM_8_PUBLIC_PATH, cwd);
}

type Box = { width: number; height: number };

function answer(answers: PetitionPdfFillInput["answers"], key: string): string {
  const value = answers?.[key];
  if (value == null) return "";
  return String(value);
}

function oneLine(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

/** Drop characters Helvetica (WinAnsi) cannot draw, after normalizing punctuation. */
export function textForWinAnsi(font: PDFFont, raw: string): string {
  const normalized = raw
    .replace(/\u00A0/g, " ")
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\r\n\t]+/g, " ");
  let out = "";
  for (const ch of normalized) {
    try {
      font.encodeText(ch);
      out += ch;
    } catch {
      /* skip */
    }
  }
  return out.replace(/ {2,}/g, " ").trim();
}

function widgetBox(form: PDFForm, fieldName: string): Box | null {
  try {
    const widgets = form.getTextField(fieldName).acroField.getWidgets();
    const rect = widgets[0]?.getRectangle();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return { width: rect.width, height: rect.height };
  } catch {
    return null;
  }
}

function maxSizeForHeight(font: PDFFont, height: number, cap: number): number {
  const limit = Math.max(4, height - 2);
  for (let size = cap; size >= MIN_SIZE; size--) {
    if (font.heightAtSize(size, { descender: false }) <= limit) return size;
  }
  return MIN_SIZE;
}

function widthAt(font: PDFFont, text: string, size: number): number {
  return font.widthOfTextAtSize(text, size);
}

function fits(font: PDFFont, text: string, width: number, size: number): boolean {
  return widthAt(font, text, size) <= Math.max(4, width - PAD);
}

function chooseSize(font: PDFFont, text: string, box: Box, cap = BODY_MAX): number | null {
  const max = maxSizeForHeight(font, box.height, cap);
  for (let size = max; size >= MIN_SIZE; size--) {
    if (fits(font, text, box.width, size)) return size;
  }
  return null;
}

function splitToWidth(
  font: PDFFont,
  text: string,
  width: number,
  size: number,
): { head: string; tail: string } {
  const clean = oneLine(text);
  if (!clean) return { head: "", tail: "" };
  if (fits(font, clean, width, size)) return { head: clean, tail: "" };
  const words = clean.split(" ");
  let head = "";
  let index = 0;
  for (; index < words.length; index++) {
    const next = head ? `${head} ${words[index]}` : words[index];
    if (!fits(font, next, width, size)) break;
    head = next;
  }
  if (!head) {
    const word = words[0] ?? "";
    let chars = "";
    for (const ch of word) {
      if (!fits(font, chars + ch, width, size)) break;
      chars += ch;
    }
    const rest = [word.slice(chars.length), ...words.slice(1)].filter(Boolean).join(" ");
    return { head: chars, tail: rest };
  }
  return { head, tail: words.slice(index).join(" ") };
}

function truncateToWidth(font: PDFFont, text: string, width: number, size: number): string {
  const ellipsis = "...";
  if (fits(font, text, width, size)) return text;
  let kept = "";
  for (const ch of text) {
    const next = kept + ch;
    if (!fits(font, next + ellipsis, width, size)) break;
    kept = next;
  }
  kept = kept.replace(/\s+$/g, "");
  if (!kept) return "";
  return fits(font, kept + ellipsis, width, size) ? kept + ellipsis : kept;
}

function leftInset(fieldName: string): number {
  return FIELD_LEFT_INSET[fieldName] ?? 0;
}

function indentText(font: PDFFont, text: string, size: number, inset: number): string {
  if (inset <= 0 || !text) return text;
  const space = font.widthOfTextAtSize(" ", size);
  if (!(space > 0)) return text;
  const count = Math.max(1, Math.round(inset / space));
  return `${" ".repeat(count)}${text}`;
}

function writeField(
  form: PDFForm,
  fieldName: string,
  text: string,
  size: number,
  align: TextAlignment = TextAlignment.Left,
): boolean {
  if (!text) return false;
  try {
    const field = form.getTextField(fieldName);
    field.setAlignment(align);
    field.setText(text);
    field.setFontSize(size);
    return true;
  } catch {
    return false;
  }
}

/**
 * Write `raw` into one blank. Returns text that did not fit at MIN_SIZE,
 * for a continuation line. Returns "" when the blank holds everything
 * (or there was nothing to write).
 */
function placeText(
  form: PDFForm,
  font: PDFFont,
  fieldName: string,
  raw: string,
): string {
  const text = textForWinAnsi(font, oneLine(raw));
  if (!text) return "";
  const box = widgetBox(form, fieldName);
  const inset = leftInset(fieldName);
  if (!box) {
    writeField(form, fieldName, indentText(font, text, BODY_MAX, inset), BODY_MAX);
    return "";
  }
  const fitBox = { width: Math.max(8, box.width - inset), height: box.height };
  const size = chooseSize(font, text, fitBox);
  if (size != null) {
    writeField(form, fieldName, indentText(font, text, size, inset), size);
    return "";
  }
  const splitAt = maxSizeForHeight(font, fitBox.height, BODY_MAX);
  const { head, tail } = splitToWidth(font, text, fitBox.width, splitAt);
  if (head) writeField(form, fieldName, indentText(font, head, splitAt, inset), splitAt);
  return tail;
}

/** One blank, no continuation. Text that cannot fit is kept up to an ellipsis. */
function placeSingle(form: PDFForm, font: PDFFont, fieldName: string, raw: string): boolean {
  const text = textForWinAnsi(font, oneLine(raw));
  if (!text) return false;
  const box = widgetBox(form, fieldName);
  const inset = leftInset(fieldName);
  if (!box) return writeField(form, fieldName, indentText(font, text, BODY_MAX, inset), BODY_MAX);
  const fitBox = { width: Math.max(8, box.width - inset), height: box.height };
  const size = chooseSize(font, text, fitBox);
  if (size != null) {
    return writeField(form, fieldName, indentText(font, text, size, inset), size);
  }
  const clipped = truncateToWidth(font, text, fitBox.width, MIN_SIZE);
  if (!clipped) return false;
  return writeField(form, fieldName, indentText(font, clipped, MIN_SIZE, inset), MIN_SIZE);
}

function placeMark(form: PDFForm, font: PDFFont, fieldName: string): void {
  const box = widgetBox(form, fieldName);
  const size = box ? maxSizeForHeight(font, box.height, MARK_MAX) : MARK_MAX;
  // "X" is always narrower than these blanks; still shrink if a box is tiny.
  const markSize =
    box && !fits(font, "X", box.width, size)
      ? chooseSize(font, "X", box, size) ?? MIN_SIZE
      : size;
  writeField(form, fieldName, "X", markSize, TextAlignment.Center);
}

function placeYesNo(
  form: PDFForm,
  font: PDFFont,
  raw: string,
  yesField: string,
  noField: string,
): void {
  const choice = yesNoChoice(raw);
  if (choice === "yes") placeMark(form, font, yesField);
  else if (choice === "no") placeMark(form, font, noField);
}

function feeTextForInput(input: PetitionPdfFillInput): string | null {
  if (input.answers && Object.prototype.hasOwnProperty.call(input.answers, "fee_enclosed")) {
    return feeEnclosedText(parseMoneyToCents(answer(input.answers, "fee_enclosed")));
  }
  return feeEnclosedText(input.feeCents ?? null);
}

function fillPetitioner(
  form: PDFForm,
  font: PDFFont,
  answers: NonNullable<PetitionPdfFillInput["answers"]>,
): void {
  const F = IOWA_FORM_8_PDF_FIELDS;
  const put = (fieldName: string, raw: string) => placeSingle(form, font, fieldName, raw);

  put(F.firstName, answer(answers, "first_name"));
  put(F.middleName, answer(answers, "middle_name"));
  put(F.lastName, answer(answers, "last_name"));
  put(F.dob, formatPetitionDate(answer(answers, "dob")) ?? "");
  put(F.placeOfBirth, answer(answers, "place_of_birth"));
  put(F.mailingAddress, answer(answers, "mailing_address"));
  put(F.city, answer(answers, "city"));
  put(F.state, answer(answers, "state"));
  put(F.zip, answer(answers, "zip"));
  put(F.homePhone, phoneForForm8(answer(answers, "home_phone")) ?? "");
  put(F.cellPhone, phoneForForm8(answer(answers, "cell_phone")) ?? "");
  put(F.email, answer(answers, "email"));

  placeYesNo(form, font, answer(answers, "supreme_being"), F.supremeBeingYes, F.supremeBeingNo);
  put(
    F.iowaSince,
    formatPetitionDate(answer(answers, "iowa_since") || answer(answers, "resided_since")) ?? "",
  );
  put(F.prevCity, answer(answers, "prev_city"));
  put(F.prevState, answer(answers, "prev_state"));

  const spouseOverflow = placeText(form, font, F.spouseName, answer(answers, "wife_name"));
  const childrenOverflow = placeText(
    form,
    font,
    F.minorChildren,
    answer(answers, "minor_children"),
  );
  const familyTail = [spouseOverflow, childrenOverflow].filter(Boolean).join(" ");
  if (familyTail) placeSingle(form, font, F.spouseOrChildrenContinuation, familyTail);

  placeYesNo(form, font, answer(answers, "conviction"), F.convictionYes, F.convictionNo);
  if (yesNoChoice(answer(answers, "conviction")) === "yes") {
    const convictionTail = placeText(
      form,
      font,
      F.convictionExplain,
      answer(answers, "conviction_explain"),
    );
    if (convictionTail) placeSingle(form, font, F.convictionContinuation, convictionTail);
  }

  placeYesNo(form, font, answer(answers, "background_check"), F.backgroundYes, F.backgroundNo);
  placeYesNo(form, font, answer(answers, "prior_petition"), F.priorPetitionYes, F.priorPetitionNo);

  if (yesNoChoice(answer(answers, "prior_petition")) === "yes") {
    put(F.priorLodgeName, answer(answers, "prior_lodge_name"));
    put(F.priorLodgeNumber, answer(answers, "prior_lodge_number"));
    put(F.priorLodgeLocation, answer(answers, "prior_lodge_location"));
    put(
      F.priorPetitionDate,
      priorPetitionOnText(answer(answers, "prior_petition_date"), answer(answers, "prior_rejected")),
    );
  }

  put(F.occupation, answer(answers, "occupation"));
  put(F.employer, answer(answers, "employer"));
  put(F.employerAddress, answer(answers, "employer_address"));
  put(F.reference1, answer(answers, "ref1"));
  put(F.reference2, answer(answers, "ref2"));
  put(F.reference3, answer(answers, "ref3"));
  put(F.date, formatPetitionDate(answer(answers, "signature_date")) ?? "");
  // `signature` is intentionally not written. See FORM_8_SIGNATURE_HANDLING.
}

/**
 * Pre-fill a petition PDF (Iowa Official Form No. 8).
 * Without `answers`, only lodge name, number, city, and fee are written and
 * the petitioner blanks stay fillable. With `answers`, every petitioner field
 * that has a value is filled. The signature line stays blank for wet ink.
 * If the template has no matching fields, the original bytes are returned.
 */
export async function fillPetitionPdf(
  template: Uint8Array,
  input: PetitionPdfFillInput,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(template, { ignoreEncryption: true });
  let form: PDFForm;
  try {
    form = doc.getForm();
  } catch {
    return template;
  }

  const font = await doc.embedFont(StandardFonts.Helvetica);
  const F = IOWA_FORM_8_PDF_FIELDS;
  const wrote = [
    placeSingle(form, font, F.lodgeName, lodgeNameForForm8(input.lodgeName)),
    placeSingle(form, font, F.lodgeNumber, input.lodgeNumber),
    placeSingle(form, font, F.lodgeCity, input.lodgeCity),
    placeSingle(form, font, F.feeEnclosed, feeTextForInput(input) ?? ""),
  ];

  if (input.answers) fillPetitioner(form, font, input.answers);

  if (!wrote.some(Boolean) && !input.answers) return template;

  try {
    form.updateFieldAppearances(font);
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

/** Stored `answersJson` is a flat string map. Anything else is not a petition. */
export function parsePetitionAnswers(raw: string): Record<string, string> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "string") out[key] = value;
      else if (typeof value === "number" || typeof value === "boolean") out[key] = String(value);
    }
    return out;
  } catch {
    return null;
  }
}

export function petitionPdfHeaders(
  filename: string | null | undefined,
  disposition: "inline" | "attachment",
): Record<string, string> {
  return {
    "Content-Type": "application/pdf",
    "Content-Disposition": `${disposition}; filename="${petitionDownloadName(filename)}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
}
