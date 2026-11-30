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

const HOME_SET = new Set<string>(HOME_COPY_FIELDS);

function esc(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function assertHomeCopyEditor(ctx: OfficerContext) {
  if (!canManageSiteSettings(ctx.role)) {
    throw new Error(
      "Only the Worshipful Master, Secretary, or an admin can change home and visit page text.",
    );
  }
}

export async function listSiteContent(lodgeId: string) {
  const pages = await prisma.contentPage.findMany({
    where: { lodgeId },
    orderBy: [{ custom: "asc" }, { sortOrder: "asc" }, { slug: "asc" }],
  });
  let home: Partial<Record<HomeCopyField, string>> = {};
  try {
    const copy = loadTenantFile().publicCopy ?? {};
    for (const key of HOME_COPY_FIELDS) {
      const v = copy[key];
      if (typeof v === "string" && v) home[key] = v;
    }
  } catch {
    home = {};
  }
  return {
    home,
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
  if (slug === "home") {
    assertReadable();
    const copy = loadTenantFile().publicCopy ?? {};
    const fields: Record<string, string> = {};
    for (const key of HOME_COPY_FIELDS) {
      const v = copy[key];
      fields[key] = typeof v === "string" ? v : "";
    }
    return { slug: "home", title: "Home page", fields, exists: true };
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
    const prev = typeof copy[key as HomeCopyField] === "string" ? String(copy[key as HomeCopyField]) : "";
    before[key] = prev;
    after[key] = next;
    any = true;
  }
  if (!any) throw new Error("Name at least one home or visit text field to change.");
  const html = Object.entries(after)
    .map(([k, v]) => `<h3>${esc(k)}</h3>${renderSafeMarkdown(v) || "<p>(cleared)</p>"}`)
    .join("");
  return {
    action: "update_home_copy" as const,
    targetId: "home",
    summary: "Update home or visit page text (not live until you confirm)",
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

export async function applyHomeCopy(ctx: OfficerContext, after: Record<string, unknown>) {
  assertHomeCopyEditor(ctx);
  clearTenantCache();
  const tenant = loadTenantFile();
  const next: TenantConfig = {
    ...tenant,
    modules: { ...tenant.modules },
    publicCopy: { ...(tenant.publicCopy ?? {}) },
  };
  const copy = next.publicCopy!;
  const changed: string[] = [];
  for (const key of HOME_COPY_FIELDS) {
    if (!(key in after)) continue;
    const multiline = key === "heroLead" || key === "sinceBody" || key === "contactLead";
    const value = multiline
      ? sanitizeMultiline(String(after[key] ?? ""), 4000)
      : sanitizePlainText(String(after[key] ?? ""), 300);
    if (value) copy[key] = value;
    else delete copy[key];
    changed.push(key);
  }
  if (!changed.length) throw new Error("Nothing to apply");
  writeTenantConfig(next);
  clearTenantCache();
  await logContentChange({
    ctx,
    action: "update_home_copy",
    targetType: "page",
    targetId: "home",
    summary: `SISec updated public page text: ${changed.join(", ")}`,
    after: { changed },
    source: "ai_assistant",
  });
}
