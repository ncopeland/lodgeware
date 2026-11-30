import { hasAdminPowers } from "@/lib/roles";

/**
 * Pure rules for portal record editing (officers, minutes, bylaws, roster,
 * pipeline, chat). No I/O so they can be unit-tested.
 */

/** The seven principal chairs. They map to portal roles, so they can be
 *  cleared but not removed. */
export const PRINCIPAL_OFFICES = ["WM", "SW", "JW", "T", "S", "SD", "JD"] as const;

export function isPrincipalOffice(office: string) {
  return (PRINCIPAL_OFFICES as readonly string[]).includes(office.trim().toUpperCase());
}

export class RecordError extends Error {}

/** Short seat code, e.g. "Chap", "SS", "Tyler". Letters, digits, dot, dash; 1–12 chars. */
export function normalizeOfficeCode(raw: unknown): string {
  const v = String(raw ?? "").trim();
  if (!v) throw new RecordError("Seat code is required (e.g. Chap, SS, Tyler).");
  if (!/^[A-Za-z][A-Za-z0-9.\-]{0,11}$/.test(v)) {
    throw new RecordError("Seat code: 1–12 letters or digits, starting with a letter (e.g. Chap).");
  }
  return v;
}

/** Parse a yyyy-mm-dd date input. Blank → null. Stored at noon UTC so the
 *  calendar day doesn't shift in US time zones. */
export function parseDateInput(raw: unknown, label: string): Date | null {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) throw new RecordError(`${label} must be a date.`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  if (
    Number.isNaN(d.getTime()) ||
    d.getUTCFullYear() !== Number(m[1]) ||
    d.getUTCMonth() !== Number(m[2]) - 1 ||
    d.getUTCDate() !== Number(m[3]) ||
    d.getUTCFullYear() < 1700 ||
    d.getUTCFullYear() > 2200
  ) {
    throw new RecordError(`${label} is not a valid date.`);
  }
  return d;
}

export const DEFAULT_TZ = "America/Chicago";

/** Values saved from a date-only input sit at exactly 00:00 or 12:00 UTC;
 *  those are read as that UTC calendar day. Real timestamps (e.g. "now" when
 *  a stage was advanced) are read in the lodge's time zone. */
function isDateOnly(d: Date) {
  return d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0 &&
    (d.getUTCHours() === 0 || d.getUTCHours() === 12);
}

/** yyyy-mm-dd for a date input's defaultValue. */
export function dateInputValue(d: Date | null | undefined, tz = DEFAULT_TZ): string {
  if (!d) return "";
  if (isDateOnly(d)) return d.toISOString().slice(0, 10);
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return parts; // en-CA formats as yyyy-mm-dd
}

/** Same calendar day (UTC) — used to avoid rewriting unchanged dates. */
export function sameDay(a: Date | null | undefined, b: Date | null | undefined) {
  return dateInputValue(a) === dateInputValue(b);
}

export function checkTerm(start: Date | null, end: Date | null) {
  if (start && end && end.getTime() < start.getTime()) {
    throw new RecordError("Term end must be on or after term start.");
  }
}

export function optionalText(raw: unknown, max = 2000): string | null {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  if (v.length > max) throw new RecordError(`Text is too long (max ${max} characters).`);
  return v;
}

export function requiredText(raw: unknown, label: string, max = 200): string {
  const v = String(raw ?? "").trim();
  if (!v) throw new RecordError(`${label} is required.`);
  if (v.length > max) throw new RecordError(`${label} is too long (max ${max} characters).`);
  return v;
}

export function optionalEmail(raw: unknown): string | null {
  const v = String(raw ?? "").trim().toLowerCase();
  if (!v) return null;
  if (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
    throw new RecordError("Email address doesn't look right.");
  }
  return v;
}

export function optionalPhone(raw: unknown): string | null {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const digits = v.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15 || !/^[0-9+().\-\s x]+$/i.test(v)) {
    throw new RecordError("Phone number doesn't look right.");
  }
  return v;
}

export const MINUTES_KINDS = ["stated", "special", "emergent"] as const;
export const DOC_KINDS = ["bylaws", "standing_rules", "other"] as const;
export const ROSTER_STATUSES = ["", "Candidate", "EA", "FC", "MM"] as const;
export const PIPELINE_STAGES = [
  "inquiry",
  "petition",
  "investigating",
  "candidate",
  "ea",
  "fc",
  "mm",
  "withdrawn",
  "rejected",
] as const;

export function oneOf<T extends string>(raw: unknown, allowed: readonly T[], label: string): T {
  const v = String(raw ?? "").trim() as T;
  if (!allowed.includes(v)) throw new RecordError(`${label} is not a valid choice.`);
  return v;
}

/** Chat: the author (by email), an admin, or the webmaster may delete a message. */
export function canDeleteChatMessage(
  user: { email?: string | null; role?: string | null },
  msg: { authorId?: string | null },
) {
  if (hasAdminPowers(user.role)) return true;
  const me = user.email?.trim().toLowerCase();
  const author = msg.authorId?.trim().toLowerCase();
  return Boolean(me && author && me === author);
}

/** Roster: hard delete only when no dues history would be lost. */
export function rosterDeleteBlocker(counts: { charges: number }) {
  if (counts.charges > 0) {
    return "This brother has dues records. Deactivate him instead so the dues history is kept.";
  }
  return null;
}

/** After deleting a document version, which version (if any) becomes current. */
export function nextCurrentDocument<
  T extends { id: string; kind: string; current: boolean; createdAt: Date },
>(all: T[], deleted: T): T | null {
  if (!deleted.current) return null;
  const rest = all
    .filter((d) => d.id !== deleted.id && d.kind === deleted.kind)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return rest[0] ?? null;
}

/** Upload limits for minutes and documents. */
export const RECORD_FILE_MAX_BYTES = 25 * 1024 * 1024;
const FILE_EXT_OK = /\.(pdf|doc|docx|txt)$/i;

export function checkRecordFile(file: { name: string; size: number }) {
  if (!FILE_EXT_OK.test(file.name)) {
    throw new RecordError("File must be a PDF, Word document, or text file.");
  }
  if (file.size > RECORD_FILE_MAX_BYTES) throw new RecordError("File is too large (25 MB max).");
}

export function safeStoredName(original: string, now = Date.now()) {
  const safe = original.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "file";
  return `${now}-${safe}`;
}

/** Build a portal URL with a flash message and an anchor to scroll to. */
export function flashUrl(
  base: string,
  kind: "ok" | "err",
  message: string,
  anchor?: string,
  extra?: Record<string, string>,
) {
  const q = new URLSearchParams(extra);
  q.set(kind, message.slice(0, 240));
  if (anchor) q.set("at", anchor);
  return `${base}?${q.toString()}${anchor ? `#${anchor}` : ""}`;
}

type SP = Record<string, string | string[] | undefined>;
const firstOf = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Read ?ok= / ?err= / ?at= written by flashUrl. */
export function flashFrom(sp: SP) {
  return {
    ok: firstOf(sp.ok).slice(0, 240),
    err: firstOf(sp.err).slice(0, 240),
    at: firstOf(sp.at).replace(/[^\w-]/g, ""),
  };
}

/** Calendar day of a stored date, e.g. "Nov 13, 2025". */
export function formatDay(d: Date | null | undefined, tz = DEFAULT_TZ) {
  if (!d) return "";
  return d.toLocaleDateString("en-US", {
    timeZone: isDateOnly(d) ? "UTC" : tz,
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/* ------------------------- Stage 3: dues voids ------------------------- */

export const VOID_REASON_MAX = 500;

/** A void needs a written reason (kept with the charge and in the change log). */
export function voidReason(raw: unknown, what = "the void"): string {
  const t = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (t.length < 3) throw new RecordError(`Write a short reason for ${what} (at least 3 characters).`);
  if (t.length > VOID_REASON_MAX) throw new RecordError(`Keep the reason under ${VOID_REASON_MAX} characters.`);
  return t;
}

export function isVoidCharge(c: { status: string; voidedAt?: Date | null }) {
  return c.status === "void" || Boolean(c.voidedAt);
}

/** Why a charge can't be voided right now, or null if it can. */
export function chargeVoidBlocker(c: { status: string; voidedAt?: Date | null; paidCents: number }) {
  if (isVoidCharge(c)) return "That charge is already void.";
  if (c.paidCents > 0) {
    return "This charge has payments recorded. Voiding it would hide money the lodge received, so it can't be voided. Ask an admin to correct the payment first.";
  }
  return null;
}

/** Payment-driven status (never "void"; voids are set explicitly). */
export function statusFromPayments(amountCents: number, paidCents: number) {
  return paidCents >= amountCents ? "paid" : paidCents > 0 ? "partial" : "open";
}

type LedgerEntry = { id?: string; amountCents: number; voidedAt?: Date | null; kind?: string };
type ChargeLike = { status: string; voidedAt?: Date | null; amountCents: number; payments: LedgerEntry[] };

/** Net amount paid on a charge: payments minus refunds, ignoring entries marked in error. */
export function netPaidCents(entries: LedgerEntry[]) {
  return entries.reduce((s, e) => (e.voidedAt ? s : s + e.amountCents), 0);
}

/** Balance totals with void charges excluded. */
export function duesTotals(charges: ChargeLike[]) {
  let outstandingCents = 0;
  let collectedCents = 0;
  let openCount = 0;
  let voidCount = 0;
  for (const c of charges) {
    if (isVoidCharge(c)) { voidCount++; continue; }
    const paid = netPaidCents(c.payments);
    collectedCents += paid;
    if (c.status !== "waived" && c.status !== "npd") outstandingCents += Math.max(0, c.amountCents - paid);
    if (c.status === "open" || c.status === "partial") openCount++;
  }
  return { outstandingCents, collectedCents, openCount, voidCount };
}

/* ------------------------- Stage 3: custom pages ------------------------ */

/** Slugs a custom page may never use (built-in pages and app routes). */
export const RESERVED_PAGE_SLUGS = [
  "history", "what-is-masonry", "gallery", "calendar", "visit", "join", "portal",
  "login", "install", "setup", "api", "reset-password", "p", "new", "edit",
] as const;

export const CUSTOM_PAGE_MAX = 30;

/** URL slug for a custom page: from the given slug, or from the title if blank. */
export function customPageSlug(rawSlug: unknown, title: string): string {
  const src = String(rawSlug ?? "").trim() || title;
  const slug = src
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  if (slug.length < 2) throw new RecordError("The page address needs at least 2 letters or numbers.");
  if ((RESERVED_PAGE_SLUGS as readonly string[]).includes(slug)) {
    throw new RecordError(`“${slug}” is reserved. Choose a different page address.`);
  }
  return slug;
}

/**
 * Move one page up or down. Returns the full id list in its new order
 * (callers renumber sortOrder 10, 20, 30… from it).
 */
export function movePage(ids: string[], id: string, dir: "up" | "down"): string[] {
  const i = ids.indexOf(id);
  if (i < 0) throw new RecordError("That page no longer exists.");
  const j = dir === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= ids.length) return ids.slice();
  const out = ids.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/* --------------------- v0.5.18: refunds and corrections --------------------- */

export const REFUND_METHODS = ["cash", "check", "card", "other"] as const;

/** Refund amount in cents from a dollars field; must not exceed what is net paid. */
export function refundCents(raw: unknown, netPaid: number): number {
  const t = String(raw ?? "").replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) throw new RecordError("Enter the refund amount in dollars, e.g. 25.00.");
  const cents = Math.round(Number(t) * 100);
  if (cents <= 0) throw new RecordError("The refund amount must be more than $0.");
  if (cents > netPaid) {
    throw new RecordError(`The refund can't be more than the $${(netPaid / 100).toFixed(2)} paid on this charge.`);
  }
  return cents;
}

/**
 * Why toggling one ledger entry ("entered in error" on, or undo) is not allowed, or null.
 * The net paid on a charge may never go below zero.
 */
export function ledgerToggleBlocker(entries: (LedgerEntry & { id: string })[], id: string, markInError: boolean) {
  const e = entries.find((x) => x.id === id);
  if (!e) return "That ledger entry no longer exists.";
  if (markInError && e.voidedAt) return "That entry is already marked as entered in error.";
  if (!markInError && !e.voidedAt) return "That entry isn't marked as entered in error.";
  const after = entries.map((x) => (x.id === id ? { ...x, voidedAt: markInError ? new Date() : null } : x));
  if (netPaidCents(after) < 0) {
    return markInError
      ? "This payment has refunds recorded against it. Undo or correct the refund first."
      : "Undoing this would make refunds exceed payments on this charge.";
  }
  return null;
}
