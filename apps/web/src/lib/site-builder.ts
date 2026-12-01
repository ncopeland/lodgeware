/**
 * Point-and-click preview for the officer website editor.
 *
 * Pure helpers only (no fs, no database). Drafts stay in the browser until
 * the officer saves through the existing site-settings and page actions.
 * Safe to import from edge middleware.
 */
import { isMembersPagePath } from "@/lib/members-auth-gate";
import { canEditPublicSite, canManageSiteSettings } from "@/lib/roles";

export const SITE_EDITOR_PATH = "/portal/site";
export const SITE_BUILDER_PATH = "/portal/site/builder";

/** Crawlers must not treat the preview as a second public site. */
export const BUILDER_ROBOTS = "noindex, nofollow";

export class BuilderAccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BuilderAccessError";
  }
}

export const BUILDER_HOME_REGIONS = [
  {
    id: "home.badge",
    label: "Edit badge",
    saveLabel: "Save badge",
    fields: ["heroBadge"],
  },
  {
    id: "home.lead",
    label: "Edit intro",
    saveLabel: "Save intro",
    fields: ["heroLead"],
  },
  {
    id: "home.picture",
    label: "Edit main picture",
    saveLabel: "Save main picture",
    fields: ["heroImage", "heroImageAlt", "heroImageCaption"],
  },
  {
    id: "home.officers",
    label: "Edit officers list",
    saveLabel: "Save officers list",
    fields: ["heroOfficersTitle", "homeOfficersList", "officersPublic", "pastMastersPublic"],
  },
  {
    id: "home.since",
    label: "Edit history box",
    saveLabel: "Save history box",
    fields: ["sinceTitle", "sinceBody"],
  },
] as const;

export type BuilderHomeRegionId = (typeof BUILDER_HOME_REGIONS)[number]["id"];

export const BUILDER_FIXED_PAGES = [
  { id: "history", label: "History", href: "/history" },
  { id: "what-is-masonry", label: "What is Masonry?", href: "/what-is-masonry" },
] as const;

export type BuilderFixedPageId = (typeof BUILDER_FIXED_PAGES)[number]["id"];

export type BuilderHomeValues = {
  heroImage: string;
  heroImageAlt: string;
  heroImageCaption: string;
  heroBadge: string;
  heroLead: string;
  heroOfficersTitle: string;
  homeOfficersList: boolean;
  officersPublic: boolean;
  pastMastersPublic: boolean;
  sinceTitle: string;
  sinceBody: string;
};

export type PreviewEdit<T> = {
  /** Last saved public values. A draft never replaces this by itself. */
  saved: T;
  /** What the officer sees in the preview while editing. */
  draft: T;
  /** Always false. Publishing happens only in the existing save actions. */
  published: false;
};

export function canOpenSiteBuilder(role?: string | null): boolean {
  return canEditPublicSite(role);
}

export function isSiteBuilderPath(pathname: string): boolean {
  if (!pathname) return false;
  const trimmed = pathname.replace(/\/+$/, "") || "/";
  return trimmed === SITE_BUILDER_PATH;
}

/** The preview lives under the members portal, so the auth gate already covers it. */
export function builderRequiresMemberSession(pathname = SITE_BUILDER_PATH): boolean {
  return isSiteBuilderPath(pathname) && isMembersPagePath(pathname);
}

export function builderReturnBase(raw: unknown): typeof SITE_BUILDER_PATH | typeof SITE_EDITOR_PATH {
  return raw === SITE_BUILDER_PATH ? SITE_BUILDER_PATH : SITE_EDITOR_PATH;
}

export function customPageQuery(id: string): { page: string } {
  if (/^[A-Za-z0-9_-]{1,80}$/.test(id)) return { page: `custom:${id}` };
  return { page: "home" };
}

export function parseBuilderPage(raw: unknown, customIds: readonly string[]): string {
  const v = typeof raw === "string" ? raw : "";
  if (v === "home" || v === "history" || v === "what-is-masonry") return v;
  if (v.startsWith("custom:")) {
    const id = v.slice("custom:".length);
    if (customIds.includes(id)) return v;
  }
  return "home";
}

export function isSettingsBuilderRegion(regionId: string): boolean {
  return BUILDER_HOME_REGIONS.some((region) => region.id === regionId);
}

export function canEditBuilderRegion(role: string | null | undefined, regionId: string): boolean {
  if (!canOpenSiteBuilder(role)) return false;
  if (regionId.startsWith("home.")) return isSettingsBuilderRegion(regionId) && canManageSiteSettings(role);
  if (regionId === "history" || regionId === "what-is-masonry") return true;
  if (regionId.startsWith("custom:")) {
    return /^[A-Za-z0-9_-]{1,80}$/.test(regionId.slice("custom:".length));
  }
  return false;
}

export function assertCanOpenSiteBuilder(role?: string | null): void {
  if (!canOpenSiteBuilder(role)) {
    throw new BuilderAccessError("Only officers can use the website builder.");
  }
}

export function assertCanEditBuilderRegion(role: string | null | undefined, regionId: string): void {
  assertCanOpenSiteBuilder(role);
  if (!canEditBuilderRegion(role, regionId)) {
    throw new BuilderAccessError(
      "Only the Worshipful Master, Secretary, or an admin can change website settings.",
    );
  }
}

export function openPreviewEdit<T>(saved: T): PreviewEdit<T> {
  return {
    saved: structuredClone(saved),
    draft: structuredClone(saved),
    published: false,
  };
}

export function updatePreviewDraft<T>(edit: PreviewEdit<T>, draft: T): PreviewEdit<T> {
  return {
    saved: edit.saved,
    draft: structuredClone(draft),
    published: false,
  };
}

/** Visitors keep seeing the saved page while a draft exists. */
export function publishedPreview<T>(edit: PreviewEdit<T>): T {
  return edit.saved;
}

/** The officer's live preview while they are editing. */
export function officerPreview<T>(edit: PreviewEdit<T>): T {
  return edit.draft;
}

/**
 * Payload for the existing save path, or null when the officer has not
 * confirmed. Does not write tenant.json, the database, or the change log.
 */
export function prepareBuilderSave<T>(
  role: string | null | undefined,
  regionId: string,
  edit: PreviewEdit<T>,
  confirm: boolean,
): T | null {
  assertCanEditBuilderRegion(role, regionId);
  if (confirm !== true) return null;
  return structuredClone(edit.draft);
}

export function readHomeValues(values: Record<string, string | boolean>): BuilderHomeValues {
  const text = (key: "heroImage" | "heroImageAlt" | "heroImageCaption" | "heroBadge" | "heroLead" | "heroOfficersTitle" | "sinceTitle" | "sinceBody") =>
    typeof values[key] === "string" ? values[key] : "";
  return {
    heroImage: text("heroImage"),
    heroImageAlt: text("heroImageAlt"),
    heroImageCaption: text("heroImageCaption"),
    heroBadge: text("heroBadge"),
    heroLead: text("heroLead"),
    heroOfficersTitle: text("heroOfficersTitle"),
    homeOfficersList: values.homeOfficersList === true,
    officersPublic: values.officersPublic !== false,
    pastMastersPublic: values.pastMastersPublic !== false,
    sinceTitle: text("sinceTitle"),
    sinceBody: text("sinceBody"),
  };
}

export function withHomeField(
  values: BuilderHomeValues,
  name: string,
  value: string | boolean,
): BuilderHomeValues {
  switch (name) {
    case "heroImage":
    case "heroImageAlt":
    case "heroImageCaption":
    case "heroBadge":
    case "heroLead":
    case "heroOfficersTitle":
    case "sinceTitle":
    case "sinceBody":
      if (typeof value !== "string") return values;
      return { ...values, [name]: value };
    case "homeOfficersList":
      return { ...values, homeOfficersList: value === true };
    case "officersPublic":
      return { ...values, officersPublic: value === true };
    case "pastMastersPublic":
      return { ...values, pastMastersPublic: value === true };
    default:
      return values;
  }
}

/** Same checkbox encoding as the Website settings form (`on` when checked). */
export function homeFormFields(values: BuilderHomeValues): Record<string, string> {
  const fields: Record<string, string> = {
    section: "home",
    heroImage: values.heroImage,
    heroImageAlt: values.heroImageAlt,
    heroImageCaption: values.heroImageCaption,
    heroBadge: values.heroBadge,
    heroLead: values.heroLead,
    heroOfficersTitle: values.heroOfficersTitle,
    sinceTitle: values.sinceTitle,
    sinceBody: values.sinceBody,
  };
  if (values.homeOfficersList) fields.homeOfficersList = "on";
  if (values.officersPublic) fields.officersPublic = "on";
  if (values.pastMastersPublic) fields.pastMastersPublic = "on";
  return fields;
}

export function formGetter(fields: Record<string, string>): { get(name: string): string | null } {
  return { get: (name: string) => (Object.prototype.hasOwnProperty.call(fields, name) ? fields[name] : null) };
}

export function homeLeadText(heroLead: string, automaticLead: string): string {
  const typed = heroLead.trim();
  return typed || automaticLead;
}

export function homeShowsSince(values: Pick<BuilderHomeValues, "sinceTitle" | "sinceBody">): boolean {
  return Boolean(values.sinceTitle.trim() && values.sinceBody.trim());
}

export function homeShowsOfficers(
  values: Pick<BuilderHomeValues, "homeOfficersList" | "heroOfficersTitle">,
  officerCount: number,
): boolean {
  return values.homeOfficersList && Boolean(values.heroOfficersTitle.trim()) && officerCount > 0;
}

export type PublicOfficerLine = { id: string; title: string; holderName: string };

/** Home-page officer lines: title and name only. Emails and handoff notes stay off the preview. */
export function publicOfficerRows(
  rows: readonly {
    id?: string | null;
    title?: string | null;
    holderName?: string | null;
    holderEmail?: string | null;
    email?: string | null;
    handoffNotes?: string | null;
    phone?: string | null;
  }[],
): PublicOfficerLine[] {
  const out: PublicOfficerLine[] = [];
  for (const row of rows) {
    const id = (row.id ?? "").trim();
    const title = (row.title ?? "").trim();
    const holderName = (row.holderName ?? "").trim();
    if (!id || !title || !holderName) continue;
    out.push({ id, title, holderName });
  }
  return out;
}

/** Phone and email are previewed only when the lodge already shows them publicly. */
export function publicContactLines(
  show: boolean,
  phone: string,
  email: string,
): { phone: string; email: string } {
  if (!show) return { phone: "", email: "" };
  return { phone: phone.trim(), email: email.trim() };
}

/** Meeting facts visitors already see. Portal-only notes are dropped. */
export function publicHomeFacts(input: {
  statedMeeting?: string | null;
  meetingTime?: string | null;
  street?: string | null;
  zip?: string | null;
  venueNote?: string | null;
  meetingNotes?: string | null;
  handoffNotes?: string | null;
}): {
  statedMeeting: string;
  meetingTime: string;
  street: string;
  zip: string;
  venueNote: string;
} {
  return {
    statedMeeting: (input.statedMeeting ?? "").trim(),
    meetingTime: (input.meetingTime ?? "").trim(),
    street: (input.street ?? "").trim(),
    zip: (input.zip ?? "").trim(),
    venueNote: (input.venueNote ?? "").trim(),
  };
}

/** Root-relative image path, same rule as the public site. */
export function isSafePublicImagePath(raw?: string | null): boolean {
  const u = (raw ?? "").trim();
  if (!u.startsWith("/") || u.startsWith("//") || u.includes("\\") || u.includes("..")) return false;
  return /^\/[A-Za-z0-9/_.:-]+$/.test(u);
}

/** http(s) URL for a public link already chosen by the lodge. Rejects scripts. */
export function safeHttpUrl(raw?: string | null): string {
  const u = (raw ?? "").trim();
  if (!u || /[\s<>\\]/.test(u)) return "";
  try {
    const url = new URL(u);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.toString();
  } catch {
    return "";
  }
}
