/**
 * Website settings model for the officer portal (/portal/site).
 *
 * Pure functions only (no fs, no prisma) so the round trip
 * "render current values -> submit unchanged -> identical tenant/DB" is
 * unit-tested. The server action in site-settings-actions.ts does the I/O.
 */
import type { TenantConfig } from "@/lib/tenant";
import type { PublicCopy } from "@/lib/public-copy";

export const SETTINGS_SECTIONS = [
  { id: "identity", title: "Identity" },
  { id: "contact", title: "Contact and mailing" },
  { id: "meetings", title: "Meetings and location" },
  { id: "home", title: "Home page" },
  { id: "join", title: "Join and petition" },
  { id: "social", title: "Social links" },
  { id: "appearance", title: "Appearance" },
] as const;
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

export function isSettingsSection(s: string): s is SettingsSectionId {
  return SETTINGS_SECTIONS.some((x) => x.id === s);
}

/** Lodge DB columns that mirror tenant.json values shown on public pages. */
export type LodgeSettingsRow = {
  name: string;
  number: string;
  city: string;
  state: string;
  timezone: string;
  primaryColor: string;
  accentColor: string;
  bgColor: string;
  inkColor: string;
  statedMeeting: string | null;
  meetingTime: string | null;
  meetingNotes: string | null;
  street: string | null;
  zip: string | null;
  venueNote: string | null;
  mailingStreet: string | null;
  mailingCity: string | null;
  mailingState: string | null;
  mailingZip: string | null;
  phone: string | null;
  email: string | null;
};

export type FieldKind =
  | "text"
  | "textarea"
  | "email"
  | "tel"
  | "zip"
  | "state"
  | "color"
  | "url"
  | "checkbox"
  | "select"
  | "money"
  | "timezone";

export type FieldDef = {
  name: string;
  label: string;
  kind: FieldKind;
  help?: string;
  required?: boolean;
  rows?: number;
  options?: { value: string; label: string }[];
};

export type SettingsValues = Record<string, string | boolean>;

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export const MAX_TEXT = 300;
export const MAX_LONG = 4000;

export function isValidEmail(v: string) {
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(v);
}
export function isValidPhone(v: string) {
  if (!/^[0-9+().\-\s]+$/.test(v)) return false;
  const digits = v.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}
export function isValidZip(v: string) {
  return /^\d{5}(-\d{4})?$/.test(v);
}
export function isValidState(v: string) {
  return /^[A-Z]{2}$/.test(v);
}
export function isValidColor(v: string) {
  return /^#[0-9a-fA-F]{6}$/.test(v);
}
export function isValidTimezone(v: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: v });
    return true;
  } catch {
    return false;
  }
}
/** https URL on one of Facebook's public hosts. */
export function isValidFacebookUrl(v: string) {
  try {
    const u = new URL(v);
    return (
      u.protocol === "https:" &&
      ["www.facebook.com", "facebook.com", "m.facebook.com", "fb.com", "www.fb.com"].includes(
        u.hostname.toLowerCase(),
      )
    );
  } catch {
    return false;
  }
}
export function isValidHttpsUrl(v: string) {
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
}
/** Root-relative image path accepted by safePublicImageSrc. */
export function isValidImagePath(v: string) {
  return (
    v.startsWith("/") &&
    !v.startsWith("//") &&
    !v.includes("..") &&
    !v.includes("\\") &&
    /^\/[A-Za-z0-9/_.:-]+$/.test(v)
  );
}

/* ------------------------------------------------------------------ */
/* Field definitions                                                   */
/* ------------------------------------------------------------------ */

const STATE_HELP = "Two-letter postal code, e.g. IA.";

export const PRESET_OPTIONS = [
  { value: "", label: "Automatic (from the lodge's Grand Lodge)" },
  { value: "iowa-form-8", label: "Iowa Form 8 petition" },
  { value: "generic", label: "Generic petition" },
];

export const SECTION_FIELDS: Record<SettingsSectionId, FieldDef[]> = {
  identity: [
    { name: "name", label: "Lodge name", kind: "text", required: true, help: "Without the number, e.g. Example Lodge." },
    { name: "number", label: "Lodge number", kind: "text", required: true },
    { name: "city", label: "City", kind: "text", required: true },
    { name: "timezone", label: "Time zone", kind: "timezone", required: true, help: "IANA name, e.g. America/Chicago." },
  ],
  contact: [
    { name: "phone", label: "Lodge phone", kind: "tel" },
    { name: "email", label: "Lodge email", kind: "email" },
    {
      name: "contactPublic",
      label: "Show phone and email on public pages",
      kind: "checkbox",
      help: "When off, visitors use the contact form only.",
    },
    { name: "contactLead", label: "Intro above the Visit page contact form", kind: "textarea", rows: 2, help: "Leave blank for the standard wording." },
    { name: "mailingStreet", label: "Mailing street or PO Box", kind: "text" },
    { name: "mailingCity", label: "Mailing city", kind: "text" },
    { name: "mailingState", label: "Mailing state", kind: "state", help: STATE_HELP },
    { name: "mailingZip", label: "Mailing ZIP", kind: "zip", help: "12345 or 12345-6789." },
  ],
  meetings: [
    { name: "statedMeeting", label: "Stated meeting schedule", kind: "text", help: "e.g. Second Thursday of each month." },
    { name: "meetingTime", label: "Meeting time", kind: "text", help: "e.g. 7:00 PM." },
    { name: "meetingNotes", label: "Meeting notes (portal only)", kind: "textarea", rows: 3 },
    { name: "street", label: "Meeting place street address", kind: "text" },
    { name: "zip", label: "Meeting place ZIP", kind: "zip" },
    {
      name: "venueNote",
      label: "Directions note",
      kind: "textarea",
      rows: 2,
      help: "Shown under the meeting address on the home, Visit, and calendar pages, e.g. parking or entrance.",
    },
  ],
  home: [
    { name: "heroImageAlt", label: "Main picture description (alt text)", kind: "text", help: "For screen readers. Leave blank to use the caption." },
    { name: "heroImageCaption", label: "Main picture caption", kind: "text" },
    { name: "heroBadge", label: "Badge above the lodge name", kind: "text", help: "Optional small banner. Leave blank for none." },
    { name: "heroLead", label: "Intro paragraph", kind: "textarea", rows: 4, help: "Leave blank for an automatic sentence built from the city and meeting schedule." },
    { name: "heroOfficersTitle", label: "Officers list heading", kind: "text", help: "e.g. 2026 Officers. Leave blank to hide the officers list." },
    { name: "homeOfficersList", label: "Show the officers list on the home page", kind: "checkbox",
      help: "When on, the home page shows the officers list under the intro (if a heading is set). When off, the home page never shows it." },
    { name: "officersPublic", label: "Show current officers", kind: "checkbox" },
    { name: "pastMastersPublic", label: "Show past masters", kind: "checkbox" },
    { name: "sinceTitle", label: "History box heading", kind: "text", help: "e.g. Since 1901. Both heading and text are needed to show the box." },
    { name: "sinceBody", label: "History box text", kind: "textarea", rows: 3 },
  ],
  join: [
    { name: "petitionEnabled", label: "Show the Join page", kind: "checkbox" },
    { name: "onlineEnabled", label: "Accept online petitions", kind: "checkbox" },
    { name: "pdfEnabled", label: "Offer the printable PDF petition", kind: "checkbox" },
    { name: "preset", label: "Petition form", kind: "select", options: PRESET_OPTIONS },
    { name: "defaultFeeDollars", label: "Petition fee (dollars)", kind: "money", help: "Filled into the printable PDF. Leave blank to leave it empty." },
    { name: "petitionFeeHelp", label: "Fee help on the petition form", kind: "textarea", rows: 4, help: "Leave blank for the standard wording." },
    { name: "petitionFeeCashNote", label: "How to pay the fee (Join page)", kind: "textarea", rows: 4, help: "Leave blank to reuse the fee help." },
    { name: "joinDescription", label: "Join page intro", kind: "textarea", rows: 3, help: "Shown under the Join heading. Leave blank for the standard intro." },
  ],
  social: [
    { name: "facebookUrl", label: "Facebook page URL", kind: "url", help: "https://www.facebook.com/… Leave blank for no Facebook links." },
    { name: "facebookLinkText", label: "Intro link text", kind: "text", help: "Leave blank for \u201cFacebook\u201d." },
    { name: "hideFacebookLink", label: "Hide the intro Facebook text link (keep the button)", kind: "checkbox" },
    { name: "facebookButtonText", label: "Button label", kind: "text", help: "Leave blank for \u201cVisit us on Facebook\u201d." },
  ],
  appearance: [
    { name: "primary", label: "Primary color", kind: "color" },
    { name: "accent", label: "Accent color", kind: "color" },
    { name: "bg", label: "Background color", kind: "color" },
    { name: "ink", label: "Text color", kind: "color" },
    { name: "headerLine", label: "Header line", kind: "text", help: "Leave blank for automatic." },
    { name: "footerLine", label: "Footer line", kind: "text", help: "Leave blank for automatic." },
    { name: "titleDefault", label: "Browser title (home page)", kind: "text", help: "Leave blank for automatic." },
    { name: "titleTemplate", label: "Browser title pattern", kind: "text", help: "Must contain %s where the page name goes. Leave blank for automatic." },
    { name: "metaDescription", label: "Search engine description", kind: "textarea", rows: 3, help: "Leave blank for automatic." },
  ],
};

/** Copy fields in each section (all live in tenant.publicCopy). */
const COPY_FIELDS: Partial<Record<SettingsSectionId, (keyof PublicCopy)[]>> = {
  contact: ["contactLead"],
  home: ["heroImageAlt", "heroImageCaption", "heroBadge", "heroLead", "heroOfficersTitle", "sinceTitle", "sinceBody"],
  join: ["petitionFeeHelp", "petitionFeeCashNote", "joinDescription"],
  social: ["facebookButtonText"],
  appearance: ["headerLine", "footerLine", "titleDefault", "titleTemplate", "metaDescription"],
};

const MULTILINE = new Set([
  "contactLead",
  "meetingNotes",
  "venueNote",
  "heroLead",
  "sinceBody",
  "petitionFeeHelp",
  "petitionFeeCashNote",
  "joinDescription",
  "metaDescription",
]);

/* ------------------------------------------------------------------ */
/* Current values (what the form renders)                              */
/* ------------------------------------------------------------------ */

function s(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}

/**
 * Values to prefill. DB-backed fields read the Lodge row (that is what the
 * public pages show); copy fields read tenant.publicCopy verbatim.
 */
export function currentValues(
  section: SettingsSectionId,
  tenant: TenantConfig,
  lodge: LodgeSettingsRow,
  effective: { petitionEnabled: boolean; onlineEnabled: boolean; pdfEnabled: boolean } = {
    petitionEnabled: true,
    onlineEnabled: true,
    pdfEnabled: false,
  },
): SettingsValues {
  const copy = tenant.publicCopy ?? {};
  const out: SettingsValues = {};
  for (const k of COPY_FIELDS[section] ?? []) out[k] = s(copy[k]);
  switch (section) {
    case "identity":
      Object.assign(out, {
        name: s(lodge.name),
        number: s(lodge.number),
        city: s(lodge.city),
        timezone: s(lodge.timezone || tenant.timezone),
      });
      break;
    case "contact":
      Object.assign(out, {
        phone: s(lodge.phone),
        email: s(lodge.email),
        contactPublic: tenant.contact?.public === true,
        mailingStreet: s(lodge.mailingStreet),
        mailingCity: s(lodge.mailingCity),
        mailingState: s(lodge.mailingState),
        mailingZip: s(lodge.mailingZip),
      });
      break;
    case "meetings":
      Object.assign(out, {
        statedMeeting: s(lodge.statedMeeting),
        meetingTime: s(lodge.meetingTime),
        meetingNotes: s(lodge.meetingNotes),
        street: s(lodge.street),
        zip: s(lodge.zip),
        venueNote: s(lodge.venueNote),
      });
      break;
    case "home":
      out.heroImage = s(copy.heroImage);
      out.homeOfficersList = tenant.homeOfficersList !== false;
      out.officersPublic = copy.officersPublic !== false;
      out.pastMastersPublic = copy.pastMastersPublic !== false;
      break;
    case "join": {
      const p = tenant.petition ?? {};
      Object.assign(out, {
        petitionEnabled: p.enabled ?? effective.petitionEnabled,
        onlineEnabled: p.onlineEnabled ?? effective.onlineEnabled,
        pdfEnabled: p.pdfEnabled ?? effective.pdfEnabled,
        preset: s(p.preset),
        defaultFeeDollars:
          typeof p.defaultFeeCents === "number" && p.defaultFeeCents > 0
            ? centsToDollars(p.defaultFeeCents)
            : "",
      });
      break;
    }
    case "social":
      Object.assign(out, {
        facebookUrl: s(copy.facebookUrl),
        facebookLinkText: s(copy.facebookLinkText),
        hideFacebookLink: copy.facebookLinkText === "" && Boolean(copy.facebookUrl),
      });
      break;
    case "appearance":
      Object.assign(out, {
        primary: s(lodge.primaryColor || tenant.branding?.primary),
        accent: s(lodge.accentColor || tenant.branding?.accent),
        bg: s(lodge.bgColor || tenant.branding?.bg),
        ink: s(lodge.inkColor || tenant.branding?.ink),
      });
      break;
  }
  return out;
}

export function centsToDollars(c: number): string {
  return c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2);
}

/* ------------------------------------------------------------------ */
/* Apply a submitted form                                              */
/* ------------------------------------------------------------------ */

export class SettingsError extends Error {}

function norm(raw: unknown, multiline: boolean): string {
  let v = typeof raw === "string" ? raw : "";
  v = v.replace(/\r\n/g, "\n").replace(/\0/g, "");
  v = multiline ? v.trim() : v.replace(/\s+/g, " ").trim();
  return v;
}

/** Keep the stored string when only surrounding whitespace differs. */
function sameText(stored: unknown, v: string): boolean {
  return typeof stored === "string" && stored.trim() === v;
}

/**
 * Set a publicCopy key. Blank removes the key (falls back to the automatic
 * wording) unless it was already stored as "" (an explicit "show nothing"),
 * which is preserved so an unchanged save is a no-op.
 */
function setCopy(copy: PublicCopy, key: keyof PublicCopy, v: string) {
  const rec = copy as Record<string, unknown>;
  const stored = rec[key];
  if (v === "") {
    if (stored === "") return;
    delete rec[key];
    return;
  }
  if (sameText(stored, v)) return;
  rec[key] = v;
}

function setStr(
  obj: Record<string, unknown>,
  key: string,
  v: string,
  opts: { optional?: boolean } = {},
) {
  const stored = obj[key];
  if (sameText(stored, v)) return;
  if (v === "" && opts.optional && stored === undefined) return;
  obj[key] = v;
}

export type SettingsUpdate = {
  tenant: TenantConfig;
  lodge: Partial<LodgeSettingsRow>;
  changed: string[];
};

type Form = { get(name: string): unknown };

function text(form: Form, name: string, max = MAX_TEXT): string {
  const v = norm(form.get(name), MULTILINE.has(name));
  if (v.length > (MULTILINE.has(name) ? MAX_LONG : max)) {
    throw new SettingsError(`${labelOf(name)} is too long.`);
  }
  return v;
}
function bool(form: Form, name: string): boolean {
  const v = form.get(name);
  return v === "on" || v === "true" || v === true;
}
function labelOf(name: string): string {
  for (const defs of Object.values(SECTION_FIELDS)) {
    const d = defs.find((f) => f.name === name);
    if (d) return d.label;
  }
  return name;
}

/**
 * Build the new tenant config and the Lodge DB columns for one section.
 * Throws SettingsError with a user-facing message on invalid input.
 * Unchanged values are left byte-for-byte as stored.
 */
export function applySettings(
  section: SettingsSectionId,
  tenant: TenantConfig,
  lodge: LodgeSettingsRow,
  form: Form,
  effective?: { petitionEnabled: boolean; onlineEnabled: boolean; pdfEnabled: boolean },
): SettingsUpdate {
  const next = JSON.parse(JSON.stringify(tenant)) as TenantConfig;
  next.publicCopy = { ...(next.publicCopy ?? {}) };
  const copy = next.publicCopy;
  const db: Partial<LodgeSettingsRow> = {};
  const before = currentValues(section, tenant, lodge, effective);

  const dbStr = (col: keyof LodgeSettingsRow, v: string, required = false) => {
    if (required && !v) throw new SettingsError(`${labelOf(col)} is required.`);
    const cur = lodge[col];
    if (sameText(cur, v) || ((cur == null || cur === "") && v === "")) return;
    (db as Record<string, unknown>)[col] = v === "" && !required ? null : v;
  };

  for (const k of COPY_FIELDS[section] ?? []) {
    setCopy(copy, k, text(form, k));
  }

  switch (section) {
    case "identity": {
      const name = text(form, "name");
      const number = text(form, "number");
      const city = text(form, "city");
      const tz = text(form, "timezone");
      if (!name) throw new SettingsError("Lodge name is required.");
      if (!number) throw new SettingsError("Lodge number is required.");
      if (!city) throw new SettingsError("City is required.");
      if (!isValidTimezone(tz)) throw new SettingsError("Time zone is not a valid IANA name (e.g. America/Chicago).");
      const oldCity = next.city;
      setStr(next as unknown as Record<string, unknown>, "name", name);
      setStr(next as unknown as Record<string, unknown>, "number", number);
      setStr(next as unknown as Record<string, unknown>, "city", city);
      setStr(next as unknown as Record<string, unknown>, "timezone", tz);
      if (next.address && next.address.city === oldCity && !sameText(oldCity, city)) {
        next.address.city = city;
      }
      dbStr("name", name, true);
      dbStr("number", number, true);
      dbStr("city", city, true);
      dbStr("timezone", tz, true);
      break;
    }
    case "contact": {
      const phone = text(form, "phone");
      const email = text(form, "email");
      const ms = text(form, "mailingStreet");
      const mc = text(form, "mailingCity");
      const mst = text(form, "mailingState").toUpperCase();
      const mz = text(form, "mailingZip");
      if (phone && !isValidPhone(phone)) throw new SettingsError("Phone number doesn't look right (7 to 15 digits).");
      if (email && !isValidEmail(email)) throw new SettingsError("Email address doesn't look right.");
      if (mst && !isValidState(mst)) throw new SettingsError("Mailing state must be a two-letter code, e.g. IA.");
      if (mz && !isValidZip(mz)) throw new SettingsError("Mailing ZIP must be 12345 or 12345-6789.");
      next.contact = { ...(next.contact ?? { phone: "", email: "" }) };
      setStr(next.contact as Record<string, unknown>, "phone", phone);
      setStr(next.contact as Record<string, unknown>, "email", email);
      const pub = bool(form, "contactPublic");
      if (pub !== before.contactPublic) next.contact.public = pub;
      next.mailing = { ...(next.mailing ?? { street: "", city: "", state: "", zip: "" }) };
      setStr(next.mailing as Record<string, unknown>, "street", ms);
      setStr(next.mailing as Record<string, unknown>, "city", mc);
      setStr(next.mailing as Record<string, unknown>, "state", mst);
      setStr(next.mailing as Record<string, unknown>, "zip", mz);
      dbStr("phone", phone);
      dbStr("email", email);
      dbStr("mailingStreet", ms);
      dbStr("mailingCity", mc);
      dbStr("mailingState", mst);
      dbStr("mailingZip", mz);
      break;
    }
    case "meetings": {
      const stated = text(form, "statedMeeting");
      const time = text(form, "meetingTime");
      const notes = text(form, "meetingNotes");
      const street = text(form, "street");
      const zip = text(form, "zip");
      const venue = text(form, "venueNote");
      if (zip && !isValidZip(zip)) throw new SettingsError("Meeting place ZIP must be 12345 or 12345-6789.");
      next.meeting = { ...(next.meeting ?? { stated: "", time: "" }) };
      setStr(next.meeting as Record<string, unknown>, "stated", stated);
      setStr(next.meeting as Record<string, unknown>, "time", time);
      if (!sameText(lodge.meetingNotes, notes)) {
        setStr(next.meeting as Record<string, unknown>, "notes", notes, { optional: true });
      }
      next.address = { ...(next.address ?? { street: "", city: next.city, state: next.state, zip: "" }) };
      setStr(next.address as Record<string, unknown>, "street", street);
      setStr(next.address as Record<string, unknown>, "zip", zip);
      setStr(next.address as Record<string, unknown>, "venueNote", venue, { optional: true });
      dbStr("statedMeeting", stated);
      dbStr("meetingTime", time);
      dbStr("meetingNotes", notes);
      dbStr("street", street);
      dbStr("zip", zip);
      dbStr("venueNote", venue);
      break;
    }
    case "home": {
      const hero = text(form, "heroImage");
      if (hero && !isValidImagePath(hero)) throw new SettingsError("Main picture must be an uploaded or gallery image.");
      setCopy(copy, "heroImage", hero);
      const homeOfficersList = bool(form, "homeOfficersList");
      if (homeOfficersList !== before.homeOfficersList) {
        if (homeOfficersList) delete next.homeOfficersList;
        else next.homeOfficersList = false;
      }
      for (const key of ["officersPublic", "pastMastersPublic"] as const) {
        const on = bool(form, key);
        const was = before[key] !== false;
        if (on === was) continue;
        if (on) delete copy[key];
        else copy[key] = false;
      }
      break;
    }
    case "join": {
      const p = { ...(next.petition ?? {}) } as Record<string, unknown>;
      const eff = effective ?? { petitionEnabled: true, onlineEnabled: true, pdfEnabled: false };
      const setBool = (key: string, v: boolean, effVal: boolean) => {
        if (key in p) p[key] = v;
        else if (v !== effVal) p[key] = v;
      };
      setBool("enabled", bool(form, "petitionEnabled"), eff.petitionEnabled);
      setBool("onlineEnabled", bool(form, "onlineEnabled"), eff.onlineEnabled);
      setBool("pdfEnabled", bool(form, "pdfEnabled"), eff.pdfEnabled);
      const preset = text(form, "preset");
      if (preset && !["iowa-form-8", "generic"].includes(preset)) throw new SettingsError("Unknown petition form.");
      if (preset) {
        if (p.preset !== preset) p.preset = preset;
      } else {
        delete p.preset;
      }
      const feeRaw = text(form, "defaultFeeDollars").replace(/^\$/, "");
      if (feeRaw) {
        if (!/^\d{1,5}(\.\d{1,2})?$/.test(feeRaw)) throw new SettingsError("Petition fee must be a dollar amount, e.g. 100 or 100.00.");
        const cents = Math.round(Number(feeRaw) * 100);
        if (p.defaultFeeCents !== cents) p.defaultFeeCents = cents;
      } else if (typeof p.defaultFeeCents === "number" && p.defaultFeeCents > 0) {
        delete p.defaultFeeCents;
      }
      next.petition = p as TenantConfig["petition"];
      if (tenant.petition === undefined && Object.keys(p).length === 0) delete next.petition;
      break;
    }
    case "social": {
      const url = text(form, "facebookUrl");
      if (url && !isValidFacebookUrl(url)) {
        throw new SettingsError("Facebook URL must start with https://www.facebook.com/ (or facebook.com, m.facebook.com, fb.com).");
      }
      setCopy(copy, "facebookUrl", url);
      const hide = bool(form, "hideFacebookLink");
      const linkText = text(form, "facebookLinkText");
      const rec = copy as Record<string, unknown>;
      if (hide) {
        rec.facebookLinkText = "";
      } else if (linkText === "") {
        delete rec.facebookLinkText;
      } else if (!sameText(rec.facebookLinkText, linkText)) {
        rec.facebookLinkText = linkText;
      }
      break;
    }
    case "appearance": {
      const cols = { primary: "primaryColor", accent: "accentColor", bg: "bgColor", ink: "inkColor" } as const;
      next.branding = { ...next.branding };
      for (const [k, col] of Object.entries(cols) as [keyof typeof cols, (typeof cols)[keyof typeof cols]][]) {
        const v = text(form, k);
        if (!isValidColor(v)) throw new SettingsError(`${labelOf(k)} must be a hex color like #1a2744.`);
        if (v.toLowerCase() !== s(before[k]).toLowerCase()) {
          next.branding[k] = v;
          db[col] = v;
        }
      }
      const tpl = copy.titleTemplate;
      if (tpl && tpl !== tenant.publicCopy?.titleTemplate && !tpl.includes("%s")) throw new SettingsError("Browser title pattern must contain %s.");
      break;
    }
  }

  if (Object.keys(copy).length === 0 && tenant.publicCopy === undefined) {
    delete next.publicCopy;
  }
  const changed = diffKeys(tenant, next).concat(Object.keys(db).map((k) => `db.${k}`));
  return { tenant: next, lodge: db, changed };
}

function diffKeys(a: unknown, b: unknown, prefix = ""): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (
    a && b && typeof a === "object" && typeof b === "object" &&
    !Array.isArray(a) && !Array.isArray(b)
  ) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    const out: string[] = [];
    for (const k of keys) {
      out.push(
        ...diffKeys(
          (a as Record<string, unknown>)[k],
          (b as Record<string, unknown>)[k],
          prefix ? `${prefix}.${k}` : k,
        ),
      );
    }
    return out;
  }
  return [prefix || "(root)"];
}
