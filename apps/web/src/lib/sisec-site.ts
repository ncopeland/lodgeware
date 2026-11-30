/**
 * SISec proposals for the public site the officer editor already covers.
 * These functions preview and apply. They never publish on their own.
 */
import { prisma } from "@/lib/db";
import type { OfficerContext } from "@/lib/officer-auth";
import { canManageSiteSettings } from "@/lib/roles";
import { logContentChange } from "@/lib/content-log";
import {
  BODY_MAX,
  TITLE_MAX,
  renderSafeMarkdown,
  sanitizeMultiline,
  sanitizePlainText,
} from "@/lib/content-sanitize";
import { CUSTOM_PAGE_MAX, customPageSlug } from "@/lib/record-rules";
import { clearTenantCache, loadTenantFile, type TenantConfig } from "@/lib/tenant";
import { writeTenantConfig } from "@/lib/tenant-write";
import { defaultFooterLine, defaultHeaderLine } from "@/lib/public-copy";
import { applySettings, currentValues, type LodgeSettingsRow } from "@/lib/site-settings";

export const HOME_COPY_FIELDS = [
  "heroLead",
  "heroBadge",
  "heroImageCaption",
  "heroImageAlt",
  "sinceTitle",
  "sinceBody",
  "heroOfficersTitle",
  "contactLead",
] as const;

export type HomeCopyField = (typeof HOME_COPY_FIELDS)[number];

/** Public header and footer lines from Website settings → Appearance. */
export const CHROME_LINE_FIELDS = ["headerLine", "footerLine"] as const;
export type ChromeLineField = (typeof CHROME_LINE_FIELDS)[number];

const HOME_SET = new Set<string>([...HOME_COPY_FIELDS, ...CHROME_LINE_FIELDS]);

export const CHROME_CONFIRM_MESSAGE =
  "The Worshipful Master, Secretary, or an admin can propose and confirm the header and footer lines. Ask one of them to confirm this change. Nothing has been published.";

function esc(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function assertHomeCopyEditor(ctx: OfficerContext, fields?: Record<string, unknown>) {
  if (canManageSiteSettings(ctx.role)) return;
  const chrome =
    fields != null &&
    CHROME_LINE_FIELDS.some((key) => Object.prototype.hasOwnProperty.call(fields, key));
  if (chrome) throw new Error(CHROME_CONFIRM_MESSAGE);
  throw new Error(
    "The Worshipful Master, Secretary, or an admin can change home and visit page text. Ask one of them to confirm. Nothing has been published.",
  );
}

/** What the public header and footer show right now, including the automatic line. */
export function readPublicChrome(tenant: TenantConfig) {
  const storedHeader = tenant.publicCopy?.headerLine ?? "";
  const storedFooter = tenant.publicCopy?.footerLine ?? "";
  return {
    headerLine: defaultHeaderLine(tenant),
    footerLine: defaultFooterLine(tenant),
    headerLineStored: storedHeader,
    footerLineStored: storedFooter,
    headerSource: storedHeader ? "stored" : "automatic",
    footerSource: storedFooter ? "stored" : "automatic",
  };
}

function cleanChromeLine(raw: string): string {
  const value = sanitizePlainText(raw, 300);
  if (/^automatic\s*:/i.test(value)) {
    throw new Error(
      "Pass the real header or footer text, or leave it blank to keep the automatic line. Do not store the word Automatic.",
    );
  }
  return value;
}

export async function listSiteContent(lodgeId: string) {
  const pages = await prisma.contentPage.findMany({
    where: { lodgeId },
    orderBy: [{ custom: "asc" }, { sortOrder: "asc" }, { slug: "asc" }],
  });
  let home: Partial<Record<HomeCopyField, string>> = {};
  let chrome: ReturnType<typeof readPublicChrome> | null = null;
  try {
    const tenant = loadTenantFile();
    const copy = tenant.publicCopy ?? {};
    for (const key of HOME_COPY_FIELDS) {
      const v = copy[key];
      if (typeof v === "string" && v) home[key] = v;
    }
    chrome = readPublicChrome(tenant);
  } catch {
    home = {};
    chrome = null;
  }
  return {
    home,
    chrome,
    pages: pages
      .filter((p) => !p.custom)
      .map((p) => ({
        slug: p.slug,
        title: p.title,
        updatedAt: p.updatedAt.toISOString(),
        excerpt: p.body.slice(0, 240),
      })),
    customPages: pages
      .filter((p) => p.custom)
      .map((p) => ({
        id: p.id,
        slug: p.slug,
        title: p.title,
        navLabel: p.title,
        published: p.published,
        href: `/p/${p.slug}`,
        excerpt: p.body.slice(0, 240),
      })),
  };
}

export async function readSitePage(lodgeId: string, slug: string) {
  if (slug === "home" || slug === "header" || slug === "footer" || slug === "chrome") {
    assertReadable();
    const tenant = loadTenantFile();
    const copy = tenant.publicCopy ?? {};
    const fields: Record<string, string> = {};
    for (const key of HOME_COPY_FIELDS) {
      const v = copy[key];
      fields[key] = typeof v === "string" ? v : "";
    }
    const chrome = readPublicChrome(tenant);
    return { slug, title: "Public header and footer", fields, ...chrome, exists: true };
  }
  const page = await prisma.contentPage.findFirst({ where: { lodgeId, slug } });
  if (!page) return { slug, title: "", body: "", exists: false, custom: false };
  return {
    slug: page.slug,
    id: page.id,
    title: page.title,
    body: page.body,
    published: page.published,
    custom: page.custom,
    navLabel: page.custom ? page.title : undefined,
    exists: true,
  };
}

function assertReadable() {
  loadTenantFile();
}

export async function previewCustomPage(
  lodgeId: string,
  input: { id?: string; title: string; body: string; slug?: string; published?: boolean },
) {
  const title = sanitizePlainText(input.title, TITLE_MAX);
  if (!title) throw new Error("A page title is required");
  const body = sanitizeMultiline(input.body || "", BODY_MAX);
  const slug = customPageSlug(input.slug, title);
  const published = input.published !== false;
  if (input.id) {
    const existing = await prisma.contentPage.findFirst({
      where: { id: input.id, lodgeId, custom: true },
    });
    if (!existing) throw new Error("That custom page was not found");
    if (slug !== existing.slug) {
      const clash = await prisma.contentPage.findUnique({
        where: { lodgeId_slug: { lodgeId, slug } },
      });
      if (clash) throw new Error(`A page already uses the address /p/${slug}.`);
    }
    return {
      action: "update_custom_page" as const,
      targetId: existing.id,
      summary: `Update custom page “${title}” (menu label, /p/${slug})`,
      before: {
        title: existing.title,
        slug: existing.slug,
        body: existing.body,
        published: existing.published ? "visible" : "hidden",
      },
      after: { title, slug, body, published: published ? "visible" : "hidden" },
      previewHtml: renderSafeMarkdown(body) || "<p>(empty)</p>",
    };
  }
  const count = await prisma.contentPage.count({ where: { lodgeId, custom: true } });
  if (count >= CUSTOM_PAGE_MAX) {
    throw new Error(`A lodge can have up to ${CUSTOM_PAGE_MAX} custom pages.`);
  }
  const clash = await prisma.contentPage.findUnique({
    where: { lodgeId_slug: { lodgeId, slug } },
  });
  if (clash) throw new Error(`A page already uses the address /p/${slug}.`);
  return {
    action: "create_custom_page" as const,
    targetId: `new:${slug}`,
    summary: `Propose new custom page “${title}” at /p/${slug} (not live)`,
    before: { title: "", slug: "", body: "", published: "none" },
    after: { title, slug, body, published: published ? "visible" : "hidden" },
    previewHtml: renderSafeMarkdown(body) || "<p>(empty)</p>",
  };
}

export async function previewRetireCustomPage(lodgeId: string, id: string) {
  const existing = await prisma.contentPage.findFirst({
    where: { id, lodgeId, custom: true },
  });
  if (!existing) throw new Error("That custom page was not found");
  return {
    action: "retire_custom_page" as const,
    targetId: existing.id,
    summary: `Retire custom page “${existing.title}” (/p/${existing.slug}). It is not removed until you confirm.`,
    before: {
      title: existing.title,
      slug: existing.slug,
      body: existing.body,
      published: existing.published ? "visible" : "hidden",
    },
    after: {
      title: existing.title,
      slug: existing.slug,
      body: "",
      published: "retired",
    },
    previewHtml: `<p>This removes <strong>${esc(existing.title)}</strong> from the public site and the menu (<code>/p/${esc(existing.slug)}</code>). The text stays in the change log. Nothing is removed until you confirm.</p>`,
  };
}

export function previewHomeCopy(current: TenantConfig, fields: Record<string, unknown>) {
  const before: Record<string, string> = {};
  const after: Record<string, string> = {};
  const copy = current.publicCopy ?? {};
  let any = false;
  for (const key of Object.keys(fields)) {
    if (!HOME_SET.has(key)) continue;
    const multiline = key === "heroLead" || key === "sinceBody" || key === "contactLead";
    const next = multiline
      ? sanitizeMultiline(String(fields[key] ?? ""), 4000)
      : sanitizePlainText(String(fields[key] ?? ""), 300);
    const chromeKey = key === "headerLine" || key === "footerLine";
    const prev = chromeKey
      ? key === "headerLine"
        ? defaultHeaderLine(current)
        : defaultFooterLine(current)
      : typeof copy[key as HomeCopyField] === "string"
        ? String(copy[key as HomeCopyField])
        : "";
    const stored = chromeKey ? cleanChromeLine(String(fields[key] ?? "")) : next;
    before[key] = prev;
    after[key] = stored;
    any = true;
  }
  if (!any) throw new Error("Name at least one home, visit, header, or footer field to change.");
  const html = Object.entries(after)
    .map(([k, v]) => {
      const currentLine = before[k] ?? "";
      if (k === "headerLine" || k === "footerLine") {
        const label = k === "footerLine" ? "Footer" : "Header";
        const proposed = v || "(blank — the automatic line stays)";
        return `<h3>${label}</h3><p><strong>Current</strong></p><p>${esc(currentLine)}</p><p><strong>Proposed</strong></p><p>${esc(proposed)}</p><p>Nothing is live until you confirm.</p>`;
      }
      return `<h3>${esc(k)}</h3>${renderSafeMarkdown(v) || "<p>(cleared)</p>"}`;
    })
    .join("");
  const chromeOnly = Object.keys(after).every((k) => k === "headerLine" || k === "footerLine");
  return {
    action: "update_home_copy" as const,
    targetId: chromeOnly ? "chrome" : "home",
    summary: chromeOnly
      ? "Propose header or footer line. Not live until you confirm."
      : "Update home or visit page text (not live until you confirm)",
    before,
    after,
    previewHtml: html,
  };
}

export async function applyCustomProposal(
  ctx: OfficerContext,
  action: string,
  targetId: string,
  after: Record<string, unknown>,
) {
  const title = sanitizePlainText(String(after.title || ""), TITLE_MAX);
  const body = sanitizeMultiline(String(after.body || ""), BODY_MAX);
  const published = after.published === "visible";
  if (action === "retire_custom_page") {
    const existing = await prisma.contentPage.findFirst({
      where: { id: targetId, lodgeId: ctx.lodgeId, custom: true },
    });
    if (!existing) throw new Error("That custom page was not found");
    await prisma.contentPage.delete({ where: { id: existing.id } });
    await logContentChange({
      ctx,
      action: "delete",
      targetType: "page",
      targetId: existing.id,
      summary: `SISec retired custom page “${existing.title}” (/p/${existing.slug})`,
      before: { slug: existing.slug, title: existing.title, body: existing.body, published: existing.published },
      source: "ai_assistant",
    });
    return;
  }
  const slug = customPageSlug(after.slug, title);
  if (!title) throw new Error("A page title is required");
  if (action === "create_custom_page") {
    const count = await prisma.contentPage.count({ where: { lodgeId: ctx.lodgeId, custom: true } });
    if (count >= CUSTOM_PAGE_MAX) throw new Error(`A lodge can have up to ${CUSTOM_PAGE_MAX} custom pages.`);
    const clash = await prisma.contentPage.findUnique({
      where: { lodgeId_slug: { lodgeId: ctx.lodgeId, slug } },
    });
    if (clash) throw new Error(`A page already uses the address /p/${slug}.`);
    const last = await prisma.contentPage.findFirst({
      where: { lodgeId: ctx.lodgeId, custom: true },
      orderBy: { sortOrder: "desc" },
    });
    const row = await prisma.contentPage.create({
      data: {
        lodgeId: ctx.lodgeId,
        custom: true,
        sortOrder: (last?.sortOrder ?? 0) + 10,
        title,
        body,
        slug,
        published,
      },
    });
    await logContentChange({
      ctx,
      action: "create",
      targetType: "page",
      targetId: row.id,
      summary: `SISec added custom page “${title}” (/p/${slug})`,
      after: { slug, title, published },
      source: "ai_assistant",
    });
    return;
  }
  if (action === "update_custom_page") {
    const existing = await prisma.contentPage.findFirst({
      where: { id: targetId, lodgeId: ctx.lodgeId, custom: true },
    });
    if (!existing) throw new Error("That custom page was not found");
    if (slug !== existing.slug) {
      const clash = await prisma.contentPage.findUnique({
        where: { lodgeId_slug: { lodgeId: ctx.lodgeId, slug } },
      });
      if (clash) throw new Error(`A page already uses the address /p/${slug}.`);
    }
    await prisma.contentPage.update({
      where: { id: existing.id },
      data: { title, body, slug, published },
    });
    await logContentChange({
      ctx,
      action: "update",
      targetType: "page",
      targetId: existing.id,
      summary: `SISec updated custom page “${title}”`,
      before: { slug: existing.slug, title: existing.title, body: existing.body },
      after: { slug, title, body, published },
      source: "ai_assistant",
    });
    return;
  }
  throw new Error("Unknown custom page action");
}

function withoutChrome(copy: TenantConfig["publicCopy"]) {
  const next = { ...(copy ?? {}) };
  delete next.headerLine;
  delete next.footerLine;
  return next;
}

/** True when the tenant diff is limited to headerLine and footerLine. */
function chromeOnlyTenantChange(before: TenantConfig, after: TenantConfig) {
  const a = { ...before, publicCopy: undefined };
  const b = { ...after, publicCopy: undefined };
  return (
    JSON.stringify(a) === JSON.stringify(b) &&
    JSON.stringify(withoutChrome(before.publicCopy)) === JSON.stringify(withoutChrome(after.publicCopy))
  );
}

function lodgeSettingsRow(lodge: {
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
}): LodgeSettingsRow {
  return {
    name: lodge.name,
    number: lodge.number,
    city: lodge.city,
    state: lodge.state,
    timezone: lodge.timezone,
    primaryColor: lodge.primaryColor,
    accentColor: lodge.accentColor,
    bgColor: lodge.bgColor,
    inkColor: lodge.inkColor,
    statedMeeting: lodge.statedMeeting,
    meetingTime: lodge.meetingTime,
    meetingNotes: lodge.meetingNotes,
    street: lodge.street,
    zip: lodge.zip,
    venueNote: lodge.venueNote,
    mailingStreet: lodge.mailingStreet,
    mailingCity: lodge.mailingCity,
    mailingState: lodge.mailingState,
    mailingZip: lodge.mailingZip,
    phone: lodge.phone,
    email: lodge.email,
  };
}

/**
 * Header and footer go through Website settings (Appearance).
 * Only those two publicCopy keys may change. A blank value removes the
 * stored line so the public site uses the automatic wording again.
 */
async function applyChromeLines(ctx: OfficerContext, tenant: TenantConfig, fields: Record<string, string>) {
  const lodge = await prisma.lodge.findUnique({ where: { id: ctx.lodgeId } });
  if (!lodge) throw new Error("Lodge not found");
  const row = lodgeSettingsRow(lodge);
  const values = currentValues("appearance", tenant, row);
  const bag = new Map<string, string>();
  for (const [key, value] of Object.entries(values)) {
    bag.set(key, typeof value === "boolean" ? (value ? "true" : "false") : value);
  }
  for (const key of CHROME_LINE_FIELDS) {
    if (key in fields) bag.set(key, cleanChromeLine(fields[key] ?? ""));
  }
  const update = applySettings("appearance", tenant, row, {
    get: (name) => (bag.has(name) ? bag.get(name)! : null),
  });
  if (Object.keys(update.lodge).length > 0 || !chromeOnlyTenantChange(tenant, update.tenant)) {
    throw new Error("Refusing to change anything except the header and footer lines.");
  }
  if (update.changed.length === 0) return update;
  writeTenantConfig(update.tenant);
  clearTenantCache();
  return update;
}

export async function applyHomeCopy(ctx: OfficerContext, after: Record<string, unknown>) {
  assertHomeCopyEditor(ctx, after);
  clearTenantCache();
  let tenant = loadTenantFile();
  const chrome: Record<string, string> = {};
  const rest: string[] = [];
  for (const key of CHROME_LINE_FIELDS) {
    if (key in after) chrome[key] = String(after[key] ?? "");
  }
  const next: TenantConfig = {
    ...tenant,
    modules: { ...tenant.modules },
    publicCopy: { ...(tenant.publicCopy ?? {}) },
  };
  const copy = next.publicCopy!;
  for (const key of HOME_COPY_FIELDS) {
    if (!(key in after)) continue;
    const multiline = key === "heroLead" || key === "sinceBody" || key === "contactLead";
    const value = multiline
      ? sanitizeMultiline(String(after[key] ?? ""), 4000)
      : sanitizePlainText(String(after[key] ?? ""), 300);
    if (value) copy[key] = value;
    else delete copy[key];
    rest.push(key);
  }
  if (!rest.length && !Object.keys(chrome).length) throw new Error("Nothing to apply");
  if (rest.length) tenant = next;
  if (Object.keys(chrome).length) {
    await applyChromeLines(ctx, tenant, chrome);
  } else {
    writeTenantConfig(tenant);
    clearTenantCache();
  }
  await logContentChange({
    ctx,
    action: "update_home_copy",
    targetType: "page",
    targetId: Object.keys(chrome).length ? "chrome" : "home",
    summary: `SISec updated public page text: ${[...rest, ...Object.keys(chrome)].join(", ")}`,
    after: { changed: [...rest, ...Object.keys(chrome)] },
    source: "ai_assistant",
  });
}
