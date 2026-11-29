/**
 * Public gallery credits.
 *
 * Stored attribution stays plain text. A credit that ends with an http(s)
 * URL, such as "Some source on Facebook. https://…", renders as a link on
 * the source name. Credits with no URL are left untouched.
 *
 * A date is shown only when it is already written at the end of that source
 * line ("Source on Facebook, December 30, 2025 https://…"). takenAt is not
 * read here, so gallery order is unchanged.
 */

const MONTH =
  "January|February|March|April|May|June|July|August|September|October|November|December";

const TRAILING_DATE = new RegExp(
  `,\\s+((?:${MONTH})\\s+\\d{1,2},\\s+\\d{4})$`,
  "i",
);

const URL_TOKEN = /https?:\/\/[^\s<>"']+/gi;

export type LinkedAttribution = {
  linked: true;
  label: string;
  href: string;
  date: string | null;
  /** Remainder after the URL, with a leading space when non-empty. */
  suffix: string;
};

export type GalleryAttribution = { linked: false } | LinkedAttribution;

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Drop sentence punctuation that a caption glued onto the end of a URL. */
function trimUrlToken(raw: string): string {
  let s = raw.replace(/[.,;:!?]+$/g, "");
  if (s.endsWith(")") && !s.includes("(")) s = s.slice(0, -1);
  s = s.replace(/[.,;:!?]+$/g, "");
  return s;
}

function attributionHref(raw: string): string | null {
  const s = trimUrlToken(raw.trim());
  if (!/^https?:\/\//i.test(s)) return null;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!url.hostname) return null;
  return url.href;
}

function sameHref(a: string, b: string): boolean {
  return a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
}

function hostLabel(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./i, "") || "Source";
  } catch {
    return "Source";
  }
}

function urlMatches(text: string): RegExpMatchArray[] {
  return [...text.matchAll(new RegExp(URL_TOKEN.source, "gi"))];
}

export function parseGalleryAttribution(
  raw: string | null | undefined,
): GalleryAttribution {
  const text = raw ?? "";
  const matches = urlMatches(text);
  if (matches.length === 0) return { linked: false };

  let chosen: { token: string; index: number; href: string } | null = null;
  for (let i = matches.length - 1; i >= 0; i--) {
    const match = matches[i];
    if (match.index === undefined) continue;
    const href = attributionHref(match[0]);
    if (!href) continue;
    chosen = { token: match[0], index: match.index, href };
    break;
  }
  if (!chosen) return { linked: false };

  const after = text.slice(chosen.index + chosen.token.length);
  const afterTrim = after.trim();
  const trailingOnly = afterTrim === "" || /^[)\].,;:!?]+$/.test(afterTrim);

  let label = text
    .slice(0, chosen.index)
    .replace(new RegExp(URL_TOKEN.source, "gi"), " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\s]+$/g, "")
    .trim()
    .replace(/^photos?:\s*/i, "")
    .trim();

  let date: string | null = null;
  const dateMatch = label.match(TRAILING_DATE);
  if (dateMatch && dateMatch.index !== undefined && dateMatch.index > 0) {
    date = dateMatch[1];
    label = label.slice(0, dateMatch.index).trim();
  }
  label = label.replace(/[,;:\s]+$/g, "").trim();
  if (!label) label = hostLabel(chosen.href);

  let suffix = "";
  if (!trailingOnly) {
    const rest = afterTrim
      .replace(new RegExp(URL_TOKEN.source, "gi"), " ")
      .replace(/\s+/g, " ")
      .trim();
    if (rest) suffix = ` ${rest}`;
  }

  return { linked: true, label, href: chosen.href, date, suffix };
}

function stripTrailingCredit(caption: string, parsed: LinkedAttribution): string {
  const photos = /\s*Photos?:[\s\S]*$/i.exec(caption);
  if (
    photos &&
    photos.index !== undefined &&
    photos[0].toLowerCase().includes(parsed.label.toLowerCase())
  ) {
    return caption.slice(0, photos.index).trimEnd();
  }
  const datePart = parsed.date ? `(?:,\\s*${escapeRegExp(parsed.date)})?` : "";
  const re = new RegExp(
    `\\s*${escapeRegExp(parsed.label)}${datePart}\\.?\\s*$`,
    "i",
  );
  return caption.replace(re, "").trimEnd();
}

/**
 * Caption to show on the public gallery. When the attribution has no URL the
 * caption is returned unchanged. When it does, a trailing copy of that credit
 * (including the raw URL) is removed so the description stays short.
 */
export function galleryCaptionForDisplay(
  caption: string | null | undefined,
  attribution: string | null | undefined,
): string | null {
  if (caption == null) return null;
  const parsed = parseGalleryAttribution(attribution);
  if (!parsed.linked) return caption;

  const attr = (attribution ?? "").trim();
  const end = caption.trimEnd();
  if (attr && end.endsWith(attr)) {
    const head = end.slice(0, end.length - attr.length).trimEnd();
    return head.trim() ? head : "";
  }

  let removed = false;
  let next = caption.replace(new RegExp(URL_TOKEN.source, "gi"), (token) => {
    const href = attributionHref(token);
    if (href && sameHref(href, parsed.href)) {
      removed = true;
      return "";
    }
    return token;
  });
  if (!removed) return caption;

  next = next.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n");
  const cleaned = stripTrailingCredit(next, parsed).trim();
  return cleaned;
}

/** Inner HTML of a linked credit, or null when the attribution has no URL. */
export function renderLinkedAttributionHtml(
  attribution: string | null | undefined,
): string | null {
  const parsed = parseGalleryAttribution(attribution);
  if (!parsed.linked) return null;
  const link = `<a href="${escapeHtml(parsed.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(parsed.label)}</a>`;
  const date = parsed.date ? `, ${escapeHtml(parsed.date)}` : "";
  const suffix = parsed.suffix ? escapeHtml(parsed.suffix) : "";
  return link + date + suffix;
}
