/**
 * Lodge-scoped drafts for the on-page editor.
 * saveOpenDraft never publishes. confirmOpenDraft is the only publish step.
 */
import { cookies } from "next/headers";
import { mkdir, rename, writeFile } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/db";
import { logContentChange } from "@/lib/content-log";
import { getOfficerOrNull, type OfficerContext } from "@/lib/officer-auth";
import {
  applyGalleryUpdate,
  applyPageUpdate,
  uploadRoot,
  detectImageExt,
} from "@/lib/public-content";
import { isPublicPageSlug, sanitizeMultiline, sanitizePlainText, TITLE_MAX, BODY_MAX } from "@/lib/content-sanitize";
import { commitSettingsSection } from "@/lib/site-settings-actions";
import { currentValues, isSettingsSection, type LodgeSettingsRow } from "@/lib/site-settings";
import { getLodge, getPetitionConfig, loadTenantFile, clearTenantCache } from "@/lib/tenant";
import {
  EDIT_COOKIE,
  canUsePageEditMode,
  composeImageCredit,
  parseEditMode,
  parseRegionKey,
  type EditMode,
  type RegionRef,
} from "@/lib/site-regions";

export async function pageEditState(): Promise<{ canEdit: boolean; mode: EditMode; lodgeId: string }> {
  const officer = await getOfficerOrNull();
  if (!officer || !canUsePageEditMode(officer.role)) {
    return { canEdit: false, mode: "off", lodgeId: "" };
  }
  const jar = await cookies();
  return {
    canEdit: true,
    mode: parseEditMode(jar.get(EDIT_COOKIE)?.value),
    lodgeId: officer.lodgeId,
  };
}

export type OpenDraft = {
  id: string;
  regionKey: string;
  title: string;
  body: string;
  extraJson: string;
  source: string;
  baseJson: string;
  updatedAt: Date;
};

function extraOf(raw: string): Record<string, string> {
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === "string") out[key] = item;
    }
    return out;
  } catch {
    return {};
  }
}

export async function getOpenDraft(lodgeId: string, regionKey: string): Promise<OpenDraft | null> {
  const row = await prisma.siteRegionDraft.findFirst({
    where: { lodgeId, regionKey, status: "draft" },
    orderBy: { updatedAt: "desc" },
  });
  return row;
}

export async function listOpenDrafts(lodgeId: string): Promise<OpenDraft[]> {
  return prisma.siteRegionDraft.findMany({
    where: { lodgeId, status: "draft" },
    orderBy: { updatedAt: "desc" },
  });
}

export async function listRecentRevisions(lodgeId: string) {
  return prisma.siteRegionRevision.findMany({
    where: { lodgeId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
}

export async function listRegionRevisions(lodgeId: string, regionKey: string) {
  return prisma.siteRegionRevision.findMany({
    where: { lodgeId, regionKey },
    orderBy: { createdAt: "desc" },
    take: 12,
  });
}

export async function saveOpenDraft(opts: {
  lodgeId: string;
  regionKey: string;
  title: string;
  body: string;
  extra?: Record<string, string>;
  source: "editor" | "ai_assistant";
  authorId?: string;
  base: { title: string; body: string };
}) {
  const ref = parseRegionKey(opts.regionKey);
  if (!ref) throw new Error("That part of the page cannot be edited here.");
  const title = sanitizePlainText(opts.title, TITLE_MAX);
  const body = sanitizeMultiline(opts.body, BODY_MAX);
  const existing = await getOpenDraft(opts.lodgeId, ref.key);
  const data = {
    title,
    body,
    extraJson: JSON.stringify(opts.extra ?? (existing ? extraOf(existing.extraJson) : {})),
    source: opts.source,
    authorId: opts.authorId,
  };
  if (existing) {
    return prisma.siteRegionDraft.update({ where: { id: existing.id }, data });
  }
  return prisma.siteRegionDraft.create({
    data: {
      lodgeId: opts.lodgeId,
      regionKey: ref.key,
      ...data,
      baseJson: JSON.stringify(opts.base),
      status: "draft",
    },
  });
}

function formFrom(values: Record<string, string | boolean>, overlay: Record<string, string>) {
  const map = new Map<string, string>();
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === "boolean") {
      if (value) map.set(key, "on");
    } else map.set(key, value);
  }
  for (const [key, value] of Object.entries(overlay)) map.set(key, value);
  return { get: (name: string) => (map.has(name) ? map.get(name)! : null) };
}

async function publishRegion(ctx: OfficerContext, ref: RegionRef, title: string, body: string, extra: Record<string, string>, source: "editor" | "ai_assistant") {
  if (ref.kind === "page") {
    if (isPublicPageSlug(ref.slug)) {
      await applyPageUpdate(ctx, ref.slug, title || ref.slug, body, source);
      return;
    }
    const page = await prisma.contentPage.findFirst({
      where: { lodgeId: ctx.lodgeId, slug: ref.slug, custom: true },
    });
    if (!page) throw new Error("That page does not exist. Sections cannot create a new page.");
    if (!title) throw new Error("A page title is required.");
    await prisma.contentPage.update({
      where: { id: page.id },
      data: { title, body },
    });
    await logContentChange({
      ctx,
      action: "update_page",
      targetType: "page",
      targetId: page.id,
      summary: `Published custom page “${title}”`,
      before: { title: page.title, body: page.body },
      after: { title, body },
      source,
    });
    return;
  }
  if (ref.kind === "copy") {
    if (!isSettingsSection(ref.section)) throw new Error("Unknown settings section.");
    clearTenantCache();
    const tenant = loadTenantFile();
    const lodge = await getLodge();
    const petition = getPetitionConfig();
    const values = currentValues(ref.section, tenant, lodge as unknown as LodgeSettingsRow, {
      petitionEnabled: petition.enabled !== false,
      onlineEnabled: petition.onlineEnabled !== false,
      pdfEnabled: Boolean(petition.pdfEnabled),
    });
    await commitSettingsSection(ctx, ref.section, formFrom(values, { [ref.field]: body }));
    return;
  }
  const item = await prisma.galleryItem.findFirst({ where: { id: ref.id, lodgeId: ctx.lodgeId } });
  if (!item) throw new Error("That photo was not found.");
  await applyGalleryUpdate(
    ctx,
    item.id,
    {
      title: title || item.title,
      caption: body,
      attribution: extra.attribution ?? item.attribution,
    },
    source,
  );
  if (extra.pendingFile) await commitReplacementImage(ctx.lodgeId, item.id, extra.pendingFile);
}

async function commitReplacementImage(lodgeId: string, itemId: string, pendingFile: string) {
  const lodge = await prisma.lodge.findUnique({ where: { id: lodgeId } });
  if (!lodge) throw new Error("Lodge not found");
  const root = path.resolve(uploadRoot(), lodge.slug, "gallery");
  const src = path.resolve(root, "drafts", path.basename(pendingFile));
  if (!src.startsWith(path.join(root, "drafts") + path.sep)) throw new Error("Image was not saved.");
  const ext = path.extname(src).toLowerCase();
  if (![".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext)) throw new Error("Image type is not allowed.");
  const filename = `${itemId}${ext === ".jpeg" ? ".jpg" : ext}`;
  const dest = path.resolve(root, filename);
  if (!dest.startsWith(root + path.sep)) throw new Error("Image was not saved.");
  await rename(src, dest);
  await prisma.galleryItem.update({
    where: { id: itemId },
    data: { imagePath: `/api/media/gallery/${filename}` },
  });
}

export async function storeReplacementImage(lodgeId: string, draftId: string, buf: Buffer) {
  const ext = detectImageExt(buf);
  if (!ext) throw new Error("Only JPEG, PNG, WebP, or GIF images are allowed.");
  const lodge = await prisma.lodge.findUnique({ where: { id: lodgeId } });
  if (!lodge) throw new Error("Lodge not found");
  const dir = path.join(uploadRoot(), lodge.slug, "gallery", "drafts");
  await mkdir(dir, { recursive: true });
  const filename = `${draftId}${ext}`;
  await writeFile(path.join(dir, filename), buf);
  return filename;
}

/** Publish one open draft. Refuses to run unless confirm is true. */
export async function confirmOpenDraft(ctx: OfficerContext, regionKey: string, confirm: boolean) {
  if (!canUsePageEditMode(ctx.role)) {
    throw new Error("Only the Worshipful Master, Secretary, or an admin can publish website edits.");
  }
  if (confirm !== true) return null;
  const ref = parseRegionKey(regionKey);
  if (!ref) throw new Error("That part of the page cannot be edited here.");
  const draft = await getOpenDraft(ctx.lodgeId, ref.key);
  if (!draft) return null;
  const extra = extraOf(draft.extraJson);
  const previous = JSON.parse(draft.baseJson || "{}") as { title?: string; body?: string };
  await prisma.siteRegionRevision.create({
    data: {
      lodgeId: ctx.lodgeId,
      regionKey: ref.key,
      title: previous.title ?? "",
      body: previous.body ?? "",
      extraJson: "{}",
      source: draft.source,
      summary: "Published text before this confirm",
    },
  });
  await publishRegion(
    ctx,
    ref,
    draft.title,
    draft.body,
    extra,
    draft.source === "ai_assistant" ? "ai_assistant" : "editor",
  );
  await prisma.siteRegionDraft.update({
    where: { id: draft.id },
    data: { status: "published" },
  });
  if (draft.source === "ai_assistant" && ref.kind === "page") {
    await prisma.sisecPendingChange.updateMany({
      where: {
        lodgeId: ctx.lodgeId,
        userId: ctx.userId,
        kind: "page",
        targetId: ref.slug,
        status: "pending",
      },
      data: { status: "confirmed", resolvedAt: new Date() },
    });
  }
  return draft;
}

/** Stage an older confirmed version as a new draft. Does not publish. */
export async function stageRevisionAsDraft(ctx: OfficerContext, revisionId: string) {
  if (!canUsePageEditMode(ctx.role)) {
    throw new Error("Only the Worshipful Master, Secretary, or an admin can revert website edits.");
  }
  const revision = await prisma.siteRegionRevision.findFirst({
    where: { id: revisionId, lodgeId: ctx.lodgeId },
  });
  if (!revision) throw new Error("That version was not found.");
  return saveOpenDraft({
    lodgeId: ctx.lodgeId,
    regionKey: revision.regionKey,
    title: revision.title,
    body: revision.body,
    extra: extraOf(revision.extraJson),
    source: "editor",
    authorId: ctx.userId,
    base: { title: revision.title, body: revision.body },
  });
}

export async function discardOpenDraft(ctx: OfficerContext, regionKey: string) {
  if (!canUsePageEditMode(ctx.role)) throw new Error("Not allowed.");
  const ref = parseRegionKey(regionKey);
  if (!ref) return;
  await prisma.siteRegionDraft.updateMany({
    where: { lodgeId: ctx.lodgeId, regionKey: ref.key, status: "draft" },
    data: { status: "discarded" },
  });
}

export function galleryCreditFromForm(fields: { description: string; sourceLabel: string; sourceUrl: string; date: string }) {
  return composeImageCredit(fields);
}
