/**
 * Lodge-scoped drafts for the on-page editor.
 * saveOpenDraft never publishes. confirmOpenDraft is the only publish step.
 */
import { cookies } from "next/headers";
import { mkdir, rename, writeFile } from "fs/promises";
import { randomBytes } from "crypto";
import path from "path";
import { prisma } from "@/lib/db";
import { logContentChange } from "@/lib/content-log";
import { getSiteEditorOrNull, type OfficerContext } from "@/lib/officer-auth";
import {
  applyGalleryUpdate,
  applyPageUpdate,
  deleteGalleryItem,
  detectImageExt,
  uploadGalleryImage,
  uploadRoot,
} from "@/lib/public-content";
import { isPublicPageSlug, sanitizeMultiline, sanitizePlainText, TITLE_MAX, BODY_MAX } from "@/lib/content-sanitize";
import { commitArchiveFeature, commitPublicCopyPatch, commitSettingsSection } from "@/lib/site-settings-actions";
import { currentValues, isSettingsSection, type LodgeSettingsRow } from "@/lib/site-settings";
import { getLodge, getPetitionConfig, loadTenantFile, clearTenantCache } from "@/lib/tenant";
import {
  masonryPendingIds,
  parseMasonryDoc,
  readPendingImageMap,
  rewriteMasonryImages,
  serializeMasonryDoc,
} from "@/lib/masonry-document";
import {
  EDIT_COOKIE,
  canUsePageEditMode,
  composeImageCredit,
  galleryCreditLine,
  parseEditMode,
  parseRegionKey,
  type EditMode,
  type RegionRef,
} from "@/lib/site-regions";

export async function pageEditState(): Promise<{ canEdit: boolean; mode: EditMode; lodgeId: string }> {
  const editor = await getSiteEditorOrNull();
  if (!editor || !canUsePageEditMode(editor.role, editor.canEditSite)) {
    return { canEdit: false, mode: "off", lodgeId: "" };
  }
  const jar = await cookies();
  return {
    canEdit: true,
    mode: parseEditMode(jar.get(EDIT_COOKIE)?.value),
    lodgeId: editor.lodgeId,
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

async function publishRegion(
  ctx: OfficerContext,
  ref: RegionRef,
  title: string,
  body: string,
  extra: Record<string, string>,
  source: "editor" | "ai_assistant",
  previousBody: string,
) {
  if (ref.kind === "page") {
    let nextBody = body;
    if (parseMasonryDoc(body)) {
      nextBody = await commitMasonryImages(ctx.lodgeId, body, extra);
    }
    if (isPublicPageSlug(ref.slug)) {
      await applyPageUpdate(ctx, ref.slug, title || ref.slug, nextBody, source);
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
  if (ref.kind === "pageCopy") {
    const nextBody = parseMasonryDoc(body) ? await commitMasonryImages(ctx.lodgeId, body, extra) : body;
    await commitPublicCopyPatch(ctx, { [ref.field]: nextBody }, `Published ${ref.key}`);
    return;
  }
  if (ref.kind === "imageBundle") {
    await publishImageBundle(ctx, ref.slot, body, extra);
    return;
  }
  if (ref.kind === "galleryAdd") {
    await publishAddedGalleryPhoto(ctx, title, body, extra, source);
    return;
  }
  if (ref.kind === "galleryCredit") {
    const line = galleryCreditLine({
      before: body,
      linkText: title,
      url: extra.url,
      after: extra.after,
    });
    if (title.trim() && !line.href) {
      throw new Error("The credit link needs an https address. Visitors see the link name, not the address.");
    }
    await commitPublicCopyPatch(
      ctx,
      {
        galleryCreditBefore: line.href ? line.before : "",
        galleryCreditLinkText: line.href ? line.linkText : "",
        galleryCreditUrl: line.href ?? "",
        galleryCreditAfter: line.href ? line.after : "",
        galleryCredit: line.href ? "" : line.visible,
      },
      "Published gallery credit line",
    );
    return;
  }
  if (ref.kind === "album") {
    const nextName = sanitizePlainText(body, 120);
    if (!nextName) throw new Error("An album name is required.");
    const from = previousBody.trim();
    if (!from) throw new Error("That album was not found.");
    await prisma.galleryItem.updateMany({
      where: { lodgeId: ctx.lodgeId, album: from },
      data: { album: nextName },
    });
    await logContentChange({
      ctx,
      action: "update_gallery",
      targetType: "gallery",
      targetId: ref.slug,
      summary: `Renamed album “${from}” to “${nextName}”`,
      before: { album: from },
      after: { album: nextName },
      source,
    });
    return;
  }
  if (ref.kind !== "gallery") throw new Error("That part of the page cannot be edited here.");
  if (extra.remove === "yes") {
    await deleteGalleryItem(ctx, ref.id, source);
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

export async function storeReplacementImage(lodgeId: string, draftId: string, buf: Buffer, part = "") {
  const ext = detectImageExt(buf);
  if (!ext) throw new Error("Only JPEG, PNG, WebP, or GIF images are allowed.");
  if (!/^[a-z0-9]+$/i.test(draftId)) throw new Error("Image was not saved.");
  const safePart = /^m[1-9][0-9]{0,5}$/.test(part) ? part : "";
  const lodge = await prisma.lodge.findUnique({ where: { id: lodgeId } });
  if (!lodge) throw new Error("Lodge not found");
  const dir = path.join(uploadRoot(), lodge.slug, "gallery", "drafts");
  await mkdir(dir, { recursive: true });
  const filename = `${draftId}${safePart ? `-${safePart}` : ""}${ext}`;
  await writeFile(path.join(dir, filename), buf);
  return filename;
}

/** Move draft-only Masonry pictures into the public site folder and rewrite the document. */
async function commitMasonryImages(lodgeId: string, body: string, extra: Record<string, string>): Promise<string> {
  const doc = parseMasonryDoc(body);
  if (!doc) return body;
  const pending = readPendingImageMap(JSON.stringify({ pendingImages: extra.pendingImages ?? "" }));
  const lodge = await prisma.lodge.findUnique({ where: { id: lodgeId } });
  if (!lodge) throw new Error("Lodge not found");
  const draftRoot = path.resolve(uploadRoot(), lodge.slug, "gallery", "drafts");
  const siteDir = path.join(uploadRoot(), lodge.slug, "site");
  await mkdir(siteDir, { recursive: true });
  const published = new Map<string, string>();
  for (const id of masonryPendingIds(doc)) {
    const filename = pending[id];
    if (!filename || published.has(id)) continue;
    const src = path.resolve(draftRoot, path.basename(filename));
    if (!src.startsWith(draftRoot + path.sep)) continue;
    const ext = path.extname(src).toLowerCase();
    if (![".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext)) continue;
    const destName = `masonry-${id}-${randomBytes(3).toString("hex")}${ext === ".jpeg" ? ".jpg" : ext}`;
    const dest = path.resolve(siteDir, destName);
    if (!dest.startsWith(path.resolve(siteDir) + path.sep)) continue;
    try {
      await rename(src, dest);
    } catch {
      continue;
    }
    published.set(id, `/api/media/site/${destName}`);
  }
  const next = rewriteMasonryImages(doc, (src) => {
    if (!src.startsWith("pending:")) return src;
    return published.get(src.slice("pending:".length)) ?? "";
  });
  return serializeMasonryDoc(next);
}

async function publishPendingSiteImage(lodgeId: string, pendingFile: string): Promise<string> {
  const lodge = await prisma.lodge.findUnique({ where: { id: lodgeId } });
  if (!lodge) throw new Error("Lodge not found");
  const draftRoot = path.resolve(uploadRoot(), lodge.slug, "gallery", "drafts");
  const src = path.resolve(draftRoot, path.basename(pendingFile));
  if (!src.startsWith(draftRoot + path.sep)) throw new Error("Image was not saved.");
  const ext = path.extname(src).toLowerCase();
  if (![".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(ext)) throw new Error("Image type is not allowed.");
  const siteDir = path.join(uploadRoot(), lodge.slug, "site");
  await mkdir(siteDir, { recursive: true });
  const destName = `picture-${randomBytes(4).toString("hex")}${ext === ".jpeg" ? ".jpg" : ext}`;
  const dest = path.resolve(siteDir, destName);
  await rename(src, dest);
  return `/api/media/site/${destName}`;
}

async function publishImageBundle(
  ctx: OfficerContext,
  slot: "hero" | "archive" | "visit",
  body: string,
  extra: Record<string, string>,
) {
  const parsed = JSON.parse(body || "{}") as {
    image?: string;
    alt?: string;
    caption?: string;
    title?: string;
    text?: string;
    credit?: string;
  };
  let image = (parsed.image || "").trim();
  if (extra.pendingFile) image = await publishPendingSiteImage(ctx.lodgeId, extra.pendingFile);
  const credit = composeImageCredit({
    description: parsed.caption || "",
    sourceLabel: extra.sourceLabel || "",
    sourceUrl: extra.sourceUrl || "",
    date: extra.date,
  });
  if (slot === "hero") {
    await commitPublicCopyPatch(
      ctx,
      {
        heroImage: image,
        heroImageAlt: parsed.alt || "",
        heroImageCaption: parsed.caption || "",
        heroImageCredit: credit.visible,
      },
      "Published home picture",
    );
    return;
  }
  if (slot === "visit") {
    await commitPublicCopyPatch(
      ctx,
      {
        visitLocationImage: image,
        visitLocationAlt: parsed.alt || "",
        visitLocationCredit: credit.visible,
      },
      "Published visit picture",
    );
    return;
  }
  const current = loadTenantFile().publicCopy?.archiveFeature;
  await commitArchiveFeature(
    ctx,
    {
      title: parsed.title || current?.title || "",
      body: parsed.text || current?.body || "",
      image: image || current?.image || "",
      fullImage: image || current?.fullImage || "",
      alt: parsed.alt || current?.alt || "",
      caption: [parsed.caption, credit.visible].filter(Boolean).join(" · "),
    },
    "Published home archive picture",
  );
}

async function publishAddedGalleryPhoto(
  ctx: OfficerContext,
  title: string,
  body: string,
  extra: Record<string, string>,
  source: "editor" | "ai_assistant",
) {
  if (!extra.pendingFile) throw new Error("Choose an image to add.");
  const lodge = await prisma.lodge.findUnique({ where: { id: ctx.lodgeId } });
  if (!lodge) throw new Error("Lodge not found");
  const draftRoot = path.resolve(uploadRoot(), lodge.slug, "gallery", "drafts");
  const src = path.resolve(draftRoot, path.basename(extra.pendingFile));
  const buf = await (await import("fs/promises")).readFile(src);
  await uploadGalleryImage(ctx, {
    title: title || "Photo",
    caption: body,
    attribution: extra.attribution,
    file: { buf, name: path.basename(src) },
    source,
  });
}

/** Publish one open draft. Refuses to run unless confirm is true. */
export async function confirmOpenDraft(ctx: OfficerContext, regionKey: string, confirm: boolean) {
  if (!canUsePageEditMode(ctx.role, ctx.canEditSite)) {
    throw new Error("Only the Worshipful Master, Secretary, an admin, or an account with Web editor can publish website edits.");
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
    previous.body ?? "",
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
  if (!canUsePageEditMode(ctx.role, ctx.canEditSite)) {
    throw new Error("Only the Worshipful Master, Secretary, an admin, or an account with Web editor can revert website edits.");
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

/** Turn Web editor on or off. Does not change the account's role. */
export async function applyWebEditorGrant(lodgeId: string, userId: string, granted: boolean) {
  const user = await prisma.user.findFirst({ where: { id: userId, lodgeId } });
  if (!user) return null;
  if (user.canEditSite === granted) return user;
  return prisma.user.update({
    where: { id: user.id },
    data: { canEditSite: granted },
  });
}

export async function discardOpenDraft(ctx: OfficerContext, regionKey: string) {
  if (!canUsePageEditMode(ctx.role, ctx.canEditSite)) throw new Error("Not allowed.");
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
