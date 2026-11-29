/**
 * Public photo credits.
 *
 * Stored text stays plain. Two shapes become a link on the source name:
 *   [Grand Lodge of Iowa on Facebook](https://…), December 30, 2025
 *   Some source on Facebook. https://…
 * A date is shown only when it is already written on that credit.
 * Credits with no URL are left untouched. takenAt is not read here.
 */

const MONTH =
  "January|February|March|April|May|June|July|August|September|October|November|December";

const DATE_BODY = `(?:${MONTH})\\s+\\d{1,2},\\s+\\d{4}`;

const TRAILING_DATE = new RegExp(`,\\s+(${DATE_BODY})$`, "i");

const MARKDOWN_LINK = /\[([^\]]*)\]\(\s*(https?:\/\/[^)\s]+)\s*\)/gi;

const URL_TOKEN = /https?:\/\/[^\s<>"']+/gi;

export type LinkedAttribution = {
  linked: true;
  /** Description text before the source link. Empty for a credit-only line. */
  prefix: string;
  label: string;
  href: string;
  date: string | null;
  /** Remainder after the URL, with a leading space when non-empty. */
  suffix: string;
};

export type CreditSegment =
  | { type: "text"; text: string }
  | { type: "link"; label: string; href: string };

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

function peelDate(after: string): { date: string | null; rest: string } {
  const match = after.match(
    new RegExp(`^\\s*,?\\s*(${DATE_BODY})\\.?\\s*$`, "i"),
  );
  if (!match) return { date: null, rest: after };
  return { date: match[1], rest: "" };
}

function segmentsFromParsed(parsed: LinkedAttribution): CreditSegment[] {
  const out: CreditSegment[] = [];
  if (parsed.prefix) out.push({ type: "text", text: parsed.prefix });
  out.push({ type: "link", label: parsed.label, href: parsed.href });
  if (parsed.date) out.push({ type: "text", text: `, ${parsed.date}` });
  if (parsed.suffix) out.push({ type: "text", text: parsed.suffix });
  return out;
}

/** Markdown `[label](https://…)` credits, including a date written after the link. */
function markdownSegments(text: string): CreditSegment[] | null {
  const matches = [...text.matchAll(new RegExp(MARKDOWN_LINK.source, "gi"))].filter(
    (match) => match.index !== undefined && attributionHref(match[2] ?? ""),
  );
  if (matches.length === 0) return null;

  const segments: CreditSegment[] = [];
  let cursor = 0;
  for (const match of matches) {
    const start = match.index ?? 0;
    let lead = text.slice(cursor, start);
    const withoutPhotos = lead.replace(/\s*Photos?:\s*$/i, "");
    if (withoutPhotos !== lead) {
      lead = withoutPhotos.trimEnd();
      if (lead) lead += " ";
    }
    if (lead) segments.push({ type: "text", text: lead });

    let label = (match[1] ?? "").trim().replace(/^photos?:\s*/i, "").trim();
    const href = attributionHref(match[2] ?? "") ?? "";
    const dateInLabel = label.match(TRAILING_DATE);
    let labelDate: string | null = null;
    if (dateInLabel && dateInLabel.index !== undefined && dateInLabel.index > 0) {
      labelDate = dateInLabel[1];
      label = label.slice(0, dateInLabel.index).replace(/[,;:\s]+$/g, "").trim();
    }
    if (!label) label = hostLabel(href);
    segments.push({ type: "link", label, href });
    if (labelDate) segments.push({ type: "text", text: `, ${labelDate}` });
    cursor = start + match[0].length;
  }

  let after = text.slice(cursor);
  const last = segments[segments.length - 1];
  if (last?.type === "link") {
    const peeled = peelDate(after);
    if (peeled.date) {
      segments.push({ type: "text", text: `, ${peeled.date}` });
      after = peeled.rest;
    }
  }
  if (after) segments.push({ type: "text", text: after });
  return segments;
}

function parseTrailingUrl(raw: string | null | undefined): GalleryAttribution {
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

  let prefix = "";
  let label = text
    .slice(0, chosen.index)
    .replace(new RegExp(URL_TOKEN.source, "gi"), " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\s]+$/g, "")
    .trim();

  const photosSplit = label.match(/^(.*?)\bPhotos?:\s+(.+)$/i);
  if (photosSplit && photosSplit[1].trim()) {
    prefix = photosSplit[1].trimEnd();
    if (prefix && !/\s$/.test(prefix)) prefix += " ";
    label = photosSplit[2].trim();
  } else {
    label = label.replace(/^photos?:\s*/i, "").trim();
  }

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

  return { linked: true, prefix, label, href: chosen.href, date, suffix };
}

function attributionFromSegments(segments: CreditSegment[]): LinkedAttribution | null {
  const links = segments.filter((segment) => segment.type === "link");
  const primary = links[links.length - 1];
  if (!primary || primary.type !== "link") return null;
  const index = segments.lastIndexOf(primary);
  const prefix = segments
    .slice(0, index)
    .map((segment) => (segment.type === "text" ? segment.text : segment.label))
    .join("");
  const after = segments.slice(index + 1);
  let date: string | null = null;
  let suffix = "";
  if (
    after.length === 1 &&
    after[0].type === "text" &&
    after[0].text.match(new RegExp(`^, (${DATE_BODY})$`, "i"))
  ) {
    date = after[0].text.slice(2);
  } else {
    suffix = after
      .map((segment) => (segment.type === "text" ? segment.text : segment.label))
      .join("");
  }
  return { linked: true, prefix, label: primary.label, href: primary.href, date, suffix };
}

export function parseGalleryAttribution(
  raw: string | null | undefined,
): GalleryAttribution {
  const markdown = markdownSegments(raw ?? "");
  if (markdown) {
    return attributionFromSegments(markdown) ?? { linked: false };
  }
  return parseTrailingUrl(raw);
}

/**
 * Visible pieces of a photo credit. Null when the text has no source URL,
 * so callers can render the original string unchanged.
 * markdownOnly leaves bare URLs alone (a caption that merely mentions one).
 */
export function creditSegments(
  raw: string | null | undefined,
  opts?: { markdownOnly?: boolean },
): CreditSegment[] | null {
  const markdown = markdownSegments(raw ?? "");
  if (markdown) return markdown;
  if (opts?.markdownOnly) return null;
  const parsed = parseTrailingUrl(raw);
  if (!parsed.linked) return null;
  return segmentsFromParsed(parsed);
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
  let next = caption.replace(
    new RegExp(MARKDOWN_LINK.source, "gi"),
    (full, _label: string, url: string) => {
      const href = attributionHref(url);
      if (href && sameHref(href, parsed.href)) {
        removed = true;
        return "";
      }
      return full;
    },
  );
  next = next.replace(new RegExp(URL_TOKEN.source, "gi"), (token) => {
    const href = attributionHref(token);
    if (href && sameHref(href, parsed.href)) {
      removed = true;
      return "";
    }
    return token;
  });
  if (!removed) return caption;

  next = next.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+\n/g, "\n");
  if (parsed.date) {
    next = next.replace(
      new RegExp(`\\s*,\\s*${escapeRegExp(parsed.date)}\\.?\\s*$`, "i"),
      "",
    );
  }
  const cleaned = stripTrailingCredit(next, parsed).trim();
  return cleaned;
}

function segmentHtml(segments: CreditSegment[]): string {
  return segments
    .map((segment) =>
      segment.type === "text"
        ? escapeHtml(segment.text)
        : `<a href="${escapeHtml(segment.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(segment.label)}</a>`,
    )
    .join("");
}

/**
 * HTML for a photo credit, or null when the text should be shown unchanged.
 * markdownOnly links `[label](url)` and leaves a bare URL in the text alone.
 */
export function renderCreditHtml(
  text: string | null | undefined,
  opts?: { markdownOnly?: boolean },
): string | null {
  const segments = creditSegments(text, opts);
  if (!segments) return null;
  return segmentHtml(segments);
}

/** Inner HTML of a linked credit, or null when the attribution has no URL. */
export function renderLinkedAttributionHtml(
  attribution: string | null | undefined,
): string | null {
  return renderCreditHtml(attribution);
}
