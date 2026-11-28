/** Sanitize and render officer-editable public web content. */

export const PUBLIC_PAGE_SLUGS = ["history", "what-is-masonry"] as const;
export type PublicPageSlug = (typeof PUBLIC_PAGE_SLUGS)[number];

export const TITLE_MAX = 200;
export const BODY_MAX = 20000;
export const CAPTION_MAX = 2000;
export const EVENT_TEXT_MAX = 4000;
export const ATTR_MAX = 300;

const PAGE_SLUG_SET = new Set<string>(PUBLIC_PAGE_SLUGS);

export function isPublicPageSlug(slug: string): slug is PublicPageSlug {
  return PAGE_SLUG_SET.has(slug);
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizePlainText(s: string, max = TITLE_MAX): string {
  return s.replace(/\s+/g, " ").replace(/\0/g, "").trim().slice(0, max);
}

export function sanitizeMultiline(s: string, max = BODY_MAX): string {
  return s.replace(/\r\n/g, "\n").replace(/\0/g, "").trim().slice(0, max);
}

/** Allow http(s), mailto, or a same-origin path. Reject everything else. */
export function safeHref(url: string): string | null {
  const u = url.trim();
  if (!u || /[\s<>\\]/.test(u)) return null;
  if (/^(javascript|data|vbscript|file):/i.test(u)) return null;
  if (/^https?:\/\//i.test(u) || /^mailto:/i.test(u)) return u;
  if (u.startsWith("/") && !u.startsWith("//")) return u;
  return null;
}

function applyInline(escaped: string): string {
  // Links: [label](url) — label is already escaped; validate href.
  let out = escaped.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_m, label: string, href: string) => {
      const safe = safeHref(href.replace(/&amp;/g, "&"));
      if (!safe) return label;
      return `<a href="${escapeHtml(safe)}" rel="noopener noreferrer">${label}</a>`;
    },
  );
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  out = out.replace(/(^|[\s(])_([^_]+)_([\s).,!?]|$)/g, "$1<em>$2</em>$3");
  return out;
}

/**
 * Convert a conservative Markdown subset to safe HTML.
 * Input is escaped first, so raw HTML from the editor is never executed.
 */
export function renderSafeMarkdown(raw: string): string {
  const text = sanitizeMultiline(raw, BODY_MAX);
  if (!text) return "";
  const lines = text.split("\n");
  const html: string[] = [];
  let para: string[] = [];
  let listType: "ul" | "ol" | null = null;

  const flushPara = () => {
    if (!para.length) return;
    html.push(`<p>${applyInline(escapeHtml(para.join("\n"))).replace(/\n/g, "<br />")}</p>`);
    para = [];
  };
  const flushList = () => {
    if (listType) {
      html.push(`</${listType}>`);
      listType = null;
    }
  };

  for (const line of lines) {
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    const ul = /^[-*]\s+(.+)$/.exec(line);
    const ol = /^\d+\.\s+(.+)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    if (heading) {
      flushPara();
      flushList();
      const level = heading[1].length;
      html.push(`<h${level}>${applyInline(escapeHtml(heading[2]))}</h${level}>`);
      continue;
    }
    if (ul || ol) {
      flushPara();
      const type = ul ? "ul" : "ol";
      if (listType !== type) {
        flushList();
        html.push(`<${type}>`);
        listType = type;
      }
      const item = (ul ? ul[1] : ol![1]) ?? "";
      html.push(`<li>${applyInline(escapeHtml(item))}</li>`);
      continue;
    }
    if (quote) {
      flushPara();
      flushList();
      html.push(`<blockquote>${applyInline(escapeHtml(quote[1]))}</blockquote>`);
      continue;
    }
    if (line.trim() === "") {
      flushPara();
      flushList();
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return html.join("");
}

export const EVENT_KINDS = [
  "stated",
  "degree",
  "dinner",
  "special",
  "other",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export function sanitizeEventKind(raw: string): EventKind {
  return (EVENT_KINDS as readonly string[]).includes(raw)
    ? (raw as EventKind)
    : "other";
}
