/**
 * Lodge-scoped mutations for public website content.
 * Used by the officer editor and, later, SISec — never trust a client lodgeId.
 */
import { mkdir, unlink, writeFile } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { logContentChange, type ContentLogSource } from "@/lib/content-log";
import { queueMeetingPush } from "@/lib/push-queue";
import type { MeetingSnapshot } from "@/lib/meeting-push";
import type { OfficerContext } from "@/lib/officer-auth";
import {
  ATTR_MAX,
  BODY_MAX,
  CAPTION_MAX,
  EVENT_TEXT_MAX,
  PUBLIC_PAGE_SLUGS,
  TITLE_MAX,
  isPublicPageSlug,
  renderSafeMarkdown,
  sanitizeEventKind,
  sanitizeMultiline,
  sanitizePlainText,
  type PublicPageSlug,
} from "@/lib/content-sanitize";

export { isPublicPageSlug, PUBLIC_PAGE_SLUGS, renderSafeMarkdown } from "@/lib/content-sanitize";
export type { PublicPageSlug };

export const GALLERY_MAX_BYTES = 8 * 1024 * 1024;
const IMAGE_EXTS: Record<string, string> = {
  "ffd8ff": ".jpg",
  "89504e47": ".png",
  "47494638": ".gif",
};

export function detectImageExt(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  const hex = buf.subarray(0, 4).toString("hex");
  if (IMAGE_EXTS[hex.slice(0, 6)] === ".jpg") return ".jpg";
  if (hex === "89504e47") return ".png";
  if (hex.startsWith("47494638")) return ".gif";
  // RIFF....WEBP
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return ".webp";
  }
  return null;
}

export function uploadRoot() {
  return path.resolve(process.env.UPLOAD_DIR || "./uploads");
}

function snippet(s: string, n = 80) {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : t.slice(0, n - 1) + "…";
}

export async function listPublicPages(lodgeId: string) {
  return prisma.contentPage.findMany({
    where: { lodgeId, slug: { in: [...PUBLIC_PAGE_SLUGS] } },
    orderBy: { slug: "asc" },
  });
}

export async function getPublicPage(lodgeId: string, slug: string) {
  if (!isPublicPageSlug(slug)) return null;
  return prisma.contentPage.findUnique({
    where: { lodgeId_slug: { lodgeId, slug } },
  });
}

export type PagePreview = {
  slug: PublicPageSlug;
  title: string;
  body: string;
  html: string;
  before: { title: string; body: string } | null;
};

export async function previewPageUpdate(
  lodgeId: string,
  slug: string,
  title: string,
  body: string,
): Promise<PagePreview> {
  if (!isPublicPageSlug(slug)) throw new Error("That page cannot be edited here");
  const cleanTitle = sanitizePlainText(title, TITLE_MAX);
  const cleanBody = sanitizeMultiline(body, BODY_MAX);
  if (!cleanTitle) throw new Error("Title is required");
  const existing = await getPublicPage(lodgeId, slug);
  return {
    slug,
    title: cleanTitle,
    body: cleanBody,
    html: renderSafeMarkdown(cleanBody),
    before: existing ? { title: existing.title, body: existing.body } : null,
  };
}

export async function applyPageUpdate(
  ctx: OfficerContext,
  slug: string,
  title: string,
  body: string,
  source: ContentLogSource = "editor",
) {
  const preview = await previewPageUpdate(ctx.lodgeId, slug, title, body);
  const row = await prisma.contentPage.upsert({
    where: { lodgeId_slug: { lodgeId: ctx.lodgeId, slug: preview.slug } },
    create: {
      lodgeId: ctx.lodgeId,
      slug: preview.slug,
      title: preview.title,
      body: preview.body,
      published: true,
    },
    update: { title: preview.title, body: preview.body },
  });
  await logContentChange({
    ctx,
    action: preview.before ? "update_page" : "create_page",
    targetType: "page",
    targetId: row.id,
    summary: `Page "${preview.slug}": ${snippet(preview.title)}`,
    before: preview.before,
    after: { title: preview.title, body: preview.body },
    source,
  });
  return { ...preview, id: row.id };
}

export async function listGallery(lodgeId: string) {
  return prisma.galleryItem.findMany({
    where: { lodgeId },
    orderBy: { sortOrder: "asc" },
  });
}

export async function uploadGalleryImage(
  ctx: OfficerContext,
  opts: {
    title: string;
    caption?: string;
    attribution?: string;
    file: { buf: Buffer; name: string };
    source?: ContentLogSource;
  },
) {
  const title = sanitizePlainText(opts.title || opts.file.name, TITLE_MAX);
  if (!title) throw new Error("Title is required");
  const caption = opts.caption
    ? sanitizeMultiline(opts.caption, CAPTION_MAX)
    : null;
  const attribution = opts.attribution
    ? sanitizePlainText(opts.attribution, ATTR_MAX)
    : null;
  if (opts.file.buf.length > GALLERY_MAX_BYTES) {
    throw new Error("Image too large (8 MB max)");
  }
  if (opts.file.buf.length === 0) throw new Error("Image required");
  const ext = detectImageExt(opts.file.buf);
  if (!ext) throw new Error("Only JPEG, PNG, WebP, or GIF images are allowed");

  const lodge = await prisma.lodge.findUnique({ where: { id: ctx.lodgeId } });
  if (!lodge) throw new Error("Lodge not found");

  const last = await prisma.galleryItem.findFirst({
    where: { lodgeId: ctx.lodgeId },
    orderBy: { sortOrder: "desc" },
    select: { sortOrder: true },
  });
  const sortOrder = (last?.sortOrder ?? 0) + 10;
  const tmpId = randomBytes(8).toString("hex");

  // Create the row first so the public URL can use its id.
  const item = await prisma.galleryItem.create({
    data: {
      lodgeId: ctx.lodgeId,
      title,
      caption,
      attribution,
      imagePath: `/api/media/gallery/${tmpId}${ext}`,
      historic: false,
      sortOrder,
      takenAt: new Date(),
    },
  });
  const filename = `${item.id}${ext}`;
  const imagePath = `/api/media/gallery/${filename}`;
  const dir = path.join(uploadRoot(), lodge.slug, "gallery");
  await mkdir(dir, { recursive: true });
  const dest = path.join(dir, filename);
  await writeFile(dest, opts.file.buf);
  const updated = await prisma.galleryItem.update({
    where: { id: item.id },
    data: { imagePath },
  });
  await logContentChange({
    ctx,
    action: "upload_gallery",
    targetType: "gallery",
    targetId: updated.id,
    summary: `Uploaded gallery image: ${snippet(title)}`,
    after: { title, caption, attribution, imagePath },
    source: opts.source ?? "editor",
  });
  return updated;
}

export async function previewGalleryUpdate(
  lodgeId: string,
  id: string,
  fields: { title?: string; caption?: string | null; attribution?: string | null; sortOrder?: number },
) {
  const item = await prisma.galleryItem.findFirst({
    where: { id, lodgeId },
  });
  if (!item) throw new Error("Not found");
  const title =
    fields.title !== undefined
      ? sanitizePlainText(fields.title, TITLE_MAX)
      : item.title;
  if (!title) throw new Error("Title is required");
  const caption =
    fields.caption === undefined
      ? item.caption
      : fields.caption
        ? sanitizeMultiline(fields.caption, CAPTION_MAX)
        : null;
  const attribution =
    fields.attribution === undefined
      ? item.attribution
      : fields.attribution
        ? sanitizePlainText(fields.attribution, ATTR_MAX)
        : null;
  const sortOrder =
    typeof fields.sortOrder === "number" && Number.isFinite(fields.sortOrder)
      ? Math.max(0, Math.min(100000, Math.trunc(fields.sortOrder)))
      : item.sortOrder;
  return {
    before: {
      title: item.title,
      caption: item.caption,
      attribution: item.attribution,
      sortOrder: item.sortOrder,
    },
    after: { title, caption, attribution, sortOrder },
    item,
  };
}

export async function applyGalleryUpdate(
  ctx: OfficerContext,
  id: string,
  fields: { title?: string; caption?: string | null; attribution?: string | null; sortOrder?: number },
  source: ContentLogSource = "editor",
) {
  const preview = await previewGalleryUpdate(ctx.lodgeId, id, fields);
  const updated = await prisma.galleryItem.update({
    where: { id: preview.item.id },
    data: preview.after,
  });
  await logContentChange({
    ctx,
    action: "update_gallery",
    targetType: "gallery",
    targetId: updated.id,
    summary: `Updated gallery caption: ${snippet(updated.title)}`,
    before: preview.before,
    after: preview.after,
    source,
  });
  return updated;
}

export async function deleteGalleryItem(
  ctx: OfficerContext,
  id: string,
  source: ContentLogSource = "editor",
) {
  const item = await prisma.galleryItem.findFirst({
    where: { id, lodgeId: ctx.lodgeId },
  });
  if (!item) throw new Error("Not found");
  await prisma.galleryItem.delete({ where: { id: item.id } });
  if (item.imagePath.startsWith("/api/media/gallery/")) {
    const name = path.basename(item.imagePath);
    if (/^[a-z0-9]+\.(jpg|jpeg|png|webp|gif)$/i.test(name)) {
      const lodge = await prisma.lodge.findUnique({ where: { id: ctx.lodgeId } });
      if (lodge) {
        const dest = path.join(uploadRoot(), lodge.slug, "gallery", name);
        const root = path.join(uploadRoot(), lodge.slug, "gallery");
        if (dest.startsWith(root + path.sep)) {
          try {
            await unlink(dest);
          } catch {
            /* missing file is fine */
          }
        }
        const thumb = path.join(root, "thumbs", name);
        if (thumb.startsWith(root + path.sep)) {
          try {
            await unlink(thumb);
          } catch {
            /* missing file is fine */
          }
        }
      }
    }
  }
  await logContentChange({
    ctx,
    action: "delete_gallery",
    targetType: "gallery",
    targetId: item.id,
    summary: `Deleted gallery image: ${snippet(item.title)}`,
    before: { title: item.title, imagePath: item.imagePath },
    source,
  });
}

function parseStartsAt(raw: string, dateTbd: boolean): Date {
  const s = raw.trim();
  if (!s) {
    if (dateTbd) return new Date("2099-12-31T12:00:00");
    throw new Error("Start date is required");
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw new Error("Invalid start date");
  return d;
}

export type EventFields = {
  title: string;
  description?: string | null;
  kind?: string;
  startsAt?: string;
  location?: string | null;
  isPublic?: boolean;
  dateTbd?: boolean;
};

function cleanEventFields(fields: EventFields) {
  const title = sanitizePlainText(fields.title, TITLE_MAX);
  if (!title) throw new Error("Title is required");
  const dateTbd = Boolean(fields.dateTbd);
  const startsAt = parseStartsAt(fields.startsAt ?? "", dateTbd);
  return {
    title,
    description: fields.description
      ? sanitizeMultiline(fields.description, EVENT_TEXT_MAX)
      : null,
    kind: sanitizeEventKind(fields.kind ?? "stated"),
    startsAt,
    location: fields.location
      ? sanitizePlainText(fields.location, TITLE_MAX)
      : null,
    isPublic: Boolean(fields.isPublic),
    dateTbd,
  };
}

export async function previewEventUpsert(
  lodgeId: string,
  id: string | null,
  fields: EventFields,
) {
  const after = cleanEventFields(fields);
  let before: typeof after | null = null;
  if (id) {
    const existing = await prisma.event.findFirst({
      where: { id, lodgeId },
    });
    if (!existing) throw new Error("Not found");
    before = {
      title: existing.title,
      description: existing.description,
      kind: sanitizeEventKind(existing.kind),
      startsAt: existing.startsAt,
      location: existing.location,
      isPublic: existing.isPublic,
      dateTbd: existing.dateTbd,
    };
  }
  return { before, after };
}

export async function applyEventCreate(
  ctx: OfficerContext,
  fields: EventFields,
  source: ContentLogSource = "editor",
) {
  const { after } = await previewEventUpsert(ctx.lodgeId, null, fields);
  const row = await prisma.event.create({
    data: {
      lodgeId: ctx.lodgeId,
      authorId: ctx.userId,
      ...after,
    },
  });
  await logContentChange({
    ctx,
    action: "create_event",
    targetType: "event",
    targetId: row.id,
    summary: `Created event: ${snippet(row.title)}`,
    after,
    source,
  });
  queueMeetingPush({
    lodgeId: ctx.lodgeId,
    kind: "created",
    before: null,
    after: eventSnapshot(row),
  });
  return row;
}

export async function applyEventUpdate(
  ctx: OfficerContext,
  id: string,
  fields: EventFields,
  source: ContentLogSource = "editor",
) {
  const preview = await previewEventUpsert(ctx.lodgeId, id, fields);
  const row = await prisma.event.update({
    where: { id },
    data: preview.after,
  });
  await logContentChange({
    ctx,
    action: "update_event",
    targetType: "event",
    targetId: row.id,
    summary: `Updated event: ${snippet(row.title)}`,
    before: preview.before,
    after: preview.after,
    source,
  });
  queueMeetingPush({
    lodgeId: ctx.lodgeId,
    kind: "updated",
    before: preview.before ? eventSnapshot({ ...preview.before, id: row.id }) : null,
    after: eventSnapshot(row),
  });
  return row;
}

function eventSnapshot(row: {
  id: string;
  title: string;
  kind: string;
  startsAt: Date;
  location: string | null;
  isPublic: boolean;
  dateTbd: boolean;
}): MeetingSnapshot {
  return {
    id: row.id,
    title: row.title,
    kind: row.kind,
    startsAt: row.startsAt,
    location: row.location,
    isPublic: row.isPublic,
    dateTbd: row.dateTbd,
  };
}

export async function applyEventDelete(
  ctx: OfficerContext,
  id: string,
  source: ContentLogSource = "editor",
) {
  const existing = await prisma.event.findFirst({
    where: { id, lodgeId: ctx.lodgeId },
  });
  if (!existing) throw new Error("Not found");
  await prisma.event.delete({ where: { id: existing.id } });
  await logContentChange({
    ctx,
    action: "delete_event",
    targetType: "event",
    targetId: existing.id,
    summary: `Deleted event: ${snippet(existing.title)}`,
    before: {
      title: existing.title,
      description: existing.description,
      isPublic: existing.isPublic,
      dateTbd: existing.dateTbd,
    },
    source,
  });
}

/** Editor-only: album and date taken (drive the public gallery filters and order). */
export async function applyGalleryMeta(
  ctx: OfficerContext,
  id: string,
  fields: { album?: string | null; takenAt?: string | null },
  source: ContentLogSource = "editor",
) {
  const item = await prisma.galleryItem.findFirst({ where: { id, lodgeId: ctx.lodgeId } });
  if (!item) throw new Error("Not found");
  const data: { album?: string | null; takenAt?: Date | null } = {};
  if (fields.album !== undefined) {
    const album = fields.album ? sanitizePlainText(fields.album, 120) : null;
    if (album !== item.album) data.album = album;
  }
  if (fields.takenAt !== undefined) {
    let takenAt: Date | null = null;
    if (fields.takenAt) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.takenAt)) throw new Error("Date taken must be a date");
      takenAt = new Date(`${fields.takenAt}T12:00:00`);
      if (Number.isNaN(takenAt.getTime())) throw new Error("Date taken must be a date");
    }
    const cur = item.takenAt ? item.takenAt.toISOString().slice(0, 10) : null;
    const nxt = takenAt ? takenAt.toISOString().slice(0, 10) : null;
    if (cur !== nxt) data.takenAt = takenAt;
  }
  if (Object.keys(data).length === 0) return item;
  const updated = await prisma.galleryItem.update({ where: { id: item.id }, data });
  await logContentChange({
    ctx,
    action: "update_gallery",
    targetType: "gallery",
    targetId: item.id,
    summary: `Updated gallery album/date: ${snippet(item.title)}`,
    before: { album: item.album, takenAt: item.takenAt },
    after: data,
    source,
  });
  return updated;
}
