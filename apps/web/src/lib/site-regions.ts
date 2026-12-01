/**
 * On-page editor regions, drafts, and credits.
 * Pure: a draft is not the public page until confirm is true.
 * Safe for tests and the edge middleware (no database, no fs).
 */
import { canEditWebSite, canGrantWebEditor } from "@/lib/roles";

export const EDIT_COOKIE = "lw-site-edit";

export type EditMode = "off" | "edit" | "preview";

const COPY_REGIONS = {
  "home:heroLead": { section: "home", field: "heroLead" },
  "home:heroBadge": { section: "home", field: "heroBadge" },
  "home:heroImageCaption": { section: "home", field: "heroImageCaption" },
  "home:heroImageAlt": { section: "home", field: "heroImageAlt" },
  "home:sinceTitle": { section: "home", field: "sinceTitle" },
  "home:sinceBody": { section: "home", field: "sinceBody" },
  "visit:contactLead": { section: "contact", field: "contactLead" },
  "chrome:footerLine": { section: "appearance", field: "footerLine" },
  "chrome:headerLine": { section: "appearance", field: "headerLine" },
  "join:joinDescription": { section: "join", field: "joinDescription" },
} as const;

export type CopyRegionKey = keyof typeof COPY_REGIONS;

const PAGE_COPY = {
  "galleryPage:title": "galleryTitle",
  "galleryPage:intro": "galleryIntro",
  "galleryPage:allLabel": "galleryAllLabel",
  "calendarPage:title": "calendarTitle",
  "calendarPage:intro": "calendarIntro",
  "join:petitionOverlays": "petitionOverlays",
  "blocks:home": "homeBlocks",
  "blocks:visit": "visitBlocks",
  "blocks:gallery": "galleryBlocks",
  "blocks:join": "joinBlocks",
  "blocks:calendar": "calendarBlocks",
} as const;

const IMAGE_BUNDLES = {
  "home:heroPicture": "hero",
  "home:archiveFeature": "archive",
  "visit:locationPicture": "visit",
} as const;

export type PageCopyKey = keyof typeof PAGE_COPY;

export type RegionRef =
  | { kind: "page"; key: string; slug: string }
  | { kind: "copy"; key: CopyRegionKey; section: string; field: string }
  | { kind: "pageCopy"; key: PageCopyKey; field: (typeof PAGE_COPY)[PageCopyKey] }
  | { kind: "galleryCredit"; key: "galleryPage:credit" }
  | { kind: "album"; key: string; slug: string }
  | { kind: "gallery"; key: string; id: string }
  | { kind: "imageBundle"; key: string; slot: "hero" | "archive" | "visit" }
  | { kind: "galleryAdd"; key: "gallery:new" };

const PAGE_SLUG = /^[a-z0-9-]{2,60}$/;
const ALBUM_SLUG = /^[a-z0-9-]{1,80}$/;
const GALLERY_ID = /^[A-Za-z0-9_-]{1,80}$/;

/** Live edit mode: settings roles, or an account with the Web editor grant. */
export function canUsePageEditMode(role?: string | null, canEditSite?: boolean | null): boolean {
  return canEditWebSite(role, canEditSite);
}

export function canGrantWebEditorPermission(role?: string | null): boolean {
  return canGrantWebEditor(role);
}

export function parseEditMode(raw: unknown): EditMode {
  return raw === "edit" || raw === "preview" ? raw : "off";
}

export function parseRegionKey(raw: string): RegionRef | null {
  if (Object.prototype.hasOwnProperty.call(COPY_REGIONS, raw)) {
    const spec = COPY_REGIONS[raw as CopyRegionKey];
    return { kind: "copy", key: raw as CopyRegionKey, section: spec.section, field: spec.field };
  }
  if (Object.prototype.hasOwnProperty.call(PAGE_COPY, raw)) {
    const field = PAGE_COPY[raw as PageCopyKey];
    return { kind: "pageCopy", key: raw as PageCopyKey, field };
  }
  if (raw === "galleryPage:credit") return { kind: "galleryCredit", key: raw };
  if (raw === "gallery:new") return { kind: "galleryAdd", key: raw };
  if (Object.prototype.hasOwnProperty.call(IMAGE_BUNDLES, raw)) {
    return { kind: "imageBundle", key: raw, slot: IMAGE_BUNDLES[raw as keyof typeof IMAGE_BUNDLES] };
  }
  if (raw.startsWith("album:")) {
    const slug = raw.slice("album:".length);
    if (!ALBUM_SLUG.test(slug)) return null;
    return { kind: "album", key: raw, slug };
  }
  if (raw.startsWith("page:")) {
    const slug = raw.slice("page:".length);
    if (!PAGE_SLUG.test(slug)) return null;
    return { kind: "page", key: raw, slug };
  }
  if (raw.startsWith("gallery:")) {
    const id = raw.slice("gallery:".length);
    if (!GALLERY_ID.test(id)) return null;
    return { kind: "gallery", key: raw, id };
  }
  return null;
}

/** Same-origin return path for the edit-mode toggle. Rejects open redirects. */
export function safeEditReturn(raw: unknown): string {
  const value = typeof raw === "string" ? raw : "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.includes("\n")) {
    return "/";
  }
  const path = value.split("?")[0].split("#")[0];
  if (path.startsWith("/api") || path.includes("..")) return "/";
  return path || "/";
}

export type DraftRecord<T> = {
  published: T;
  draft: T | null;
  /** Always false. Confirming is a separate step. */
  confirmed: false;
};

export function openRegionDraft<T>(published: T): DraftRecord<T> {
  return { published, draft: null, confirmed: false };
}

/** Saving a draft does not replace the published value. */
export function saveRegionDraftState<T>(record: DraftRecord<T>, draft: T): DraftRecord<T> {
  return { published: record.published, draft, confirmed: false };
}

/** What Preview shows. The public site keeps `published` until confirm. */
export function previewRegion<T>(record: DraftRecord<T>): T {
  return record.draft ?? record.published;
}

export function publicRegion<T>(record: DraftRecord<T>): T {
  return record.published;
}

/**
 * Publish only when confirm is exactly true. Does not mutate the input record.
 * Returns null when the officer has not confirmed.
 */
export function confirmRegionDraft<T>(record: DraftRecord<T>, confirm: boolean): T | null {
  if (confirm !== true) return null;
  if (record.draft == null) return null;
  return record.draft;
}

export type PageSection = { heading: string; body: string };

/** Split an existing page on `##` headings. Does not create a page. */
export function splitPageSections(markdown: string): PageSection[] {
  const text = markdown.replace(/\r\n/g, "\n").replace(/\n+$/, "");
  if (!text.trim()) return [{ heading: "", body: "" }];
  const parts = text.split(/\n(?=##\s+)/);
  return parts.map((part) => {
    const match = /^##\s+([^\n]+)\n?([\s\S]*)$/.exec(part);
    if (!match) return { heading: "", body: part };
    return { heading: match[1].trim(), body: match[2].replace(/^\n/, "") };
  });
}

export function joinPageSections(sections: readonly PageSection[]): string {
  return sections
    .map((section) => {
      const body = section.body.replace(/\n+$/, "").trim();
      if (!section.heading) return body;
      return body ? `## ${section.heading.trim()}\n\n${body}` : `## ${section.heading.trim()}`;
    })
    .filter((part) => part.length > 0)
    .join("\n\n");
}

export function addPageSection(sections: readonly PageSection[]): PageSection[] {
  return [...sections.map((section) => ({ ...section })), { heading: "New section", body: "" }];
}

export function deletePageSection(sections: readonly PageSection[], index: number): PageSection[] {
  if (sections.length <= 1) return sections.map((section) => ({ ...section }));
  if (index < 0 || index >= sections.length) return sections.map((section) => ({ ...section }));
  return sections.filter((_, i) => i !== index);
}

export function movePageSection(
  sections: readonly PageSection[],
  index: number,
  direction: "up" | "down",
): PageSection[] {
  const next = sections.map((section) => ({ ...section }));
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || index >= next.length || target < 0 || target >= next.length) return next;
  const [row] = next.splice(index, 1);
  next.splice(target, 0, row);
  return next;
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export type ImageCreditInput = {
  description: string;
  sourceLabel: string;
  sourceUrl: string;
  /** ISO date (YYYY-MM-DD) when known. */
  date?: string;
};

export type ImageCredit = {
  caption: string;
  /** Stored credit. The URL is trailing so the public line can link the source name. */
  attribution: string;
  /** What visitors read. Never includes the raw URL. */
  visible: string;
  href: string | null;
  sourceLabel: string;
  dateLabel: string | null;
};

function cleanLine(value: string, max: number): string {
  return value.replace(/\s+/g, " ").replace(/\0/g, "").trim().slice(0, max);
}

function httpsUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value || /[\s<>\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function formatCreditDate(iso: string | undefined): string | null {
  const value = (iso ?? "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${MONTHS[month - 1]} ${day}, ${match[1]}`;
}

/**
 * Short credit: description, linked source name, and a date when known.
 * The raw URL is stored at the end of `attribution` and is not part of `visible`.
 */
export function composeImageCredit(input: ImageCreditInput): ImageCredit {
  const caption = cleanLine(input.description, 240).replace(/https?:\/\/\S+/gi, "").trim();
  const sourceLabel = cleanLine(input.sourceLabel, 80).replace(/https?:\/\/\S+/gi, "").trim();
  const href = httpsUrl(input.sourceUrl);
  const dateLabel = formatCreditDate(input.date);
  const visibleParts = [caption, sourceLabel].filter(Boolean);
  const visible = [visibleParts.join(" · "), dateLabel].filter(Boolean).join(", ");
  let attribution = "";
  if (sourceLabel && href) {
    attribution = dateLabel ? `${sourceLabel}, ${dateLabel} ${href}` : `${sourceLabel} ${href}`;
  } else if (sourceLabel) {
    attribution = dateLabel ? `${sourceLabel}, ${dateLabel}` : sourceLabel;
  }
  return { caption, attribution, visible, href, sourceLabel, dateLabel };
}

const TRAILING_URL = /(https?:\/\/\S+)\s*$/i;

/** Visible credit from a stored attribution. Drops a trailing URL. */
export function visibleCredit(attribution: string | null | undefined, caption?: string | null): string {
  const stored = (attribution ?? "").trim();
  const withoutUrl = stored.replace(TRAILING_URL, "").replace(/[,\s]+$/g, "").trim();
  const description = cleanLine(caption ?? "", 240);
  if (description && withoutUrl) return `${description} · ${withoutUrl}`;
  return description || withoutUrl;
}

export type GalleryCreditLine = {
  before: string;
  linkText: string;
  href: string | null;
  after: string;
  /** What visitors read. The address is not included. */
  visible: string;
};

/** Gallery footnote under the photo grid. The URL is stored, not shown. */
export function galleryCreditLine(input: {
  before?: string | null;
  linkText?: string | null;
  url?: string | null;
  after?: string | null;
  plain?: string | null;
}): GalleryCreditLine {
  const before = cleanLine(input.before ?? "", 240);
  const linkText = cleanLine(input.linkText ?? "", 120).replace(/https?:\/\/\S+/gi, "").trim();
  const after = cleanLine(input.after ?? "", 240);
  const href = httpsUrl(input.url ?? "");
  if (href && linkText) {
    const visible = [before, linkText, after].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    return { before, linkText, href, after, visible };
  }
  const plain = cleanLine(input.plain ?? before, 400).replace(/https?:\/\/\S+/gi, "").trim();
  return { before: plain, linkText: "", href: null, after: "", visible: plain };
}

export function renameAlbumItems<T extends { album: string | null }>(
  items: readonly T[],
  from: string,
  to: string,
): T[] {
  const next = to.trim();
  if (!from || !next || next === from) return items.map((item) => ({ ...item }));
  return items.map((item) => (item.album === from ? { ...item, album: next } : { ...item }));
}

export function creditHref(attribution: string | null | undefined): string | null {
  const match = TRAILING_URL.exec((attribution ?? "").trim());
  if (!match) return null;
  return httpsUrl(match[1].replace(/[.,;:!?)]+$/g, ""));
}
