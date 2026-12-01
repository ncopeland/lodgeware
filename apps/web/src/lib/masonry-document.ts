/**
 * What is Masonry page document.
 * Pure: drafts stay in this shape until confirm. Safe for tests.
 * Existing markdown, slideshow photos, and the closing links are the first blocks.
 */
import { BODY_MAX, safeHref } from "@/lib/content-sanitize";
import { composeImageCredit, formatCreditDate, splitPageSections, type ImageCredit } from "@/lib/site-regions";

export const MASONRY_DOC_PREFIX = "LW_MASONRY_V1\n";

const MAX_BLOCKS = 40;
const MAX_SLIDES = 24;
const ID_RE = /^m[1-9][0-9]{0,5}$/;

export type MasonrySlide = {
  id: string;
  image: string;
  alt: string;
  title: string;
  body: string;
  creditLabel: string;
  creditUrl: string;
  creditDate: string;
};

export type MasonryTextBlock = { id: string; type: "text"; heading: string; body: string };
export type MasonryImageBlock = {
  id: string;
  type: "image";
  image: string;
  alt: string;
  caption: string;
  creditLabel: string;
  creditUrl: string;
  creditDate: string;
};
export type MasonryLinkBlock = { id: string; type: "link"; label: string; href: string; before: string };
export type MasonryCalloutBlock = { id: string; type: "callout"; title: string; body: string };
export type MasonrySlideshowBlock = { id: string; type: "slideshow"; slides: MasonrySlide[] };

export type MasonryBlock =
  | MasonryTextBlock
  | MasonryImageBlock
  | MasonryLinkBlock
  | MasonryCalloutBlock
  | MasonrySlideshowBlock;

export type MasonryBlockType = MasonryBlock["type"];

export type MasonryDoc = {
  v: 1;
  nextId: number;
  blocks: MasonryBlock[];
};

export type MasonryTileSeed = {
  src: string;
  alt?: string;
  title?: string;
  body?: string;
};

export type MasonrySeed = {
  markdown?: string;
  tiles?: readonly MasonryTileSeed[];
  petition?: { before: string; label: string; href: string } | null;
  jurisdiction?: { before: string; label: string; href: string } | null;
};

function cleanLine(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .replace(/\0/g, "")
    .trim()
    .slice(0, max);
}

function cleanBody(value: unknown, max: number): string {
  return String(value ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\0/g, "")
    .trim()
    .slice(0, max);
}

function cleanDate(value: unknown): string {
  const raw = cleanLine(value, 10);
  return formatCreditDate(raw) ? raw : "";
}

/** Root-relative public image path. Draft tokens are handled separately. */
export function masonryPublicImageSrc(raw?: string | null): string | null {
  const u = (raw ?? "").trim();
  if (!u.startsWith("/") || u.startsWith("//") || u.includes("\\") || u.includes("..")) return null;
  if (!/^\/[A-Za-z0-9/_.:-]+$/.test(u)) return null;
  return u;
}

function cleanImage(value: unknown): string {
  const raw = cleanLine(value, 240);
  const pending = /^pending:(m[1-9][0-9]{0,5})$/.exec(raw);
  if (pending) return `pending:${pending[1]}`;
  return masonryPublicImageSrc(raw) ?? "";
}

/** Address used in the page. Pending uploads stay on the officer draft route. */
export function masonryDisplaySrc(image: string, draftId?: string): string | null {
  if (image.startsWith("pending:")) {
    if (!draftId) return null;
    const id = image.slice("pending:".length);
    if (!/^m[1-9][0-9]{0,5}$/.test(id) || !/^[a-z0-9]+$/i.test(draftId)) return null;
    return `/api/portal/site-draft/${draftId}?part=${id}`;
  }
  return masonryPublicImageSrc(image);
}

function cleanHref(value: unknown): string {
  return safeHref(cleanLine(value, 300)) ?? "";
}

function cloneSlide(slide: MasonrySlide): MasonrySlide {
  return { ...slide };
}

function cloneBlock(block: MasonryBlock): MasonryBlock {
  if (block.type === "slideshow") return { ...block, slides: block.slides.map(cloneSlide) };
  return { ...block };
}

export function isMasonryDocument(body: string): boolean {
  return body.trimStart().startsWith(MASONRY_DOC_PREFIX.trim());
}

export function sanitizeMasonryDoc(input: Partial<MasonryDoc> | null | undefined): MasonryDoc {
  const seen = new Set<string>();
  let nextId = Number.isInteger(input?.nextId) && (input?.nextId ?? 0) > 0 ? (input?.nextId as number) : 1;
  const takeId = (raw: unknown) => {
    const wanted = typeof raw === "string" && ID_RE.test(raw) && !seen.has(raw) ? raw : "";
    let id = wanted;
    if (!id) {
      do {
        id = `m${nextId++}`;
      } while (seen.has(id));
    }
    seen.add(id);
    const n = Number(id.slice(1));
    if (n >= nextId) nextId = n + 1;
    return id;
  };

  const blocks: MasonryBlock[] = [];
  for (const raw of (input?.blocks ?? []).slice(0, MAX_BLOCKS)) {
    if (!raw || typeof raw !== "object") continue;
    const kind = (raw as { type?: string }).type;
    const id = takeId((raw as { id?: string }).id);
    if (kind === "text") {
      const heading = cleanLine((raw as MasonryTextBlock).heading, 200);
      const body = cleanBody((raw as MasonryTextBlock).body, 4000);
      blocks.push({ id, type: "text", heading, body });
    } else if (kind === "image") {
      const image = raw as MasonryImageBlock;
      blocks.push({
        id,
        type: "image",
        image: cleanImage(image.image),
        alt: cleanLine(image.alt, 200),
        caption: cleanLine(image.caption, 500),
        creditLabel: cleanLine(image.creditLabel, 80),
        creditUrl: cleanHref(image.creditUrl),
        creditDate: cleanDate(image.creditDate),
      });
    } else if (kind === "link") {
      const link = raw as MasonryLinkBlock;
      blocks.push({
        id,
        type: "link",
        label: cleanLine(link.label, 200),
        href: cleanHref(link.href),
        before: cleanLine(link.before, 240),
      });
    } else if (kind === "callout") {
      const callout = raw as MasonryCalloutBlock;
      blocks.push({
        id,
        type: "callout",
        title: cleanLine(callout.title, 200),
        body: cleanBody(callout.body, 4000),
      });
    } else if (kind === "slideshow") {
      const slides: MasonrySlide[] = [];
      for (const slide of ((raw as MasonrySlideshowBlock).slides ?? []).slice(0, MAX_SLIDES)) {
        if (!slide || typeof slide !== "object") continue;
        slides.push({
          id: takeId(slide.id),
          image: cleanImage(slide.image),
          alt: cleanLine(slide.alt, 200),
          title: cleanLine(slide.title, 200),
          body: cleanBody(slide.body, 2000),
          creditLabel: cleanLine(slide.creditLabel, 80),
          creditUrl: cleanHref(slide.creditUrl),
          creditDate: cleanDate(slide.creditDate),
        });
      }
      blocks.push({ id, type: "slideshow", slides });
    }
  }
  return { v: 1, nextId, blocks };
}

export function blankMasonryBlock(type: MasonryBlockType, id: string): MasonryBlock {
  if (type === "text") return { id, type, heading: "New section", body: "" };
  if (type === "image") {
    return { id, type, image: "", alt: "", caption: "", creditLabel: "", creditUrl: "", creditDate: "" };
  }
  if (type === "link") return { id, type, label: "New link", href: "/join", before: "" };
  if (type === "callout") return { id, type, title: "Note", body: "" };
  return { id, type: "slideshow", slides: [] };
}

export function blankMasonrySlide(id: string): MasonrySlide {
  return {
    id,
    image: "",
    alt: "",
    title: "New slide",
    body: "",
    creditLabel: "",
    creditUrl: "",
    creditDate: "",
  };
}

/** Turn the saved page into blocks. Legacy markdown stays the text. Photos become slides. */
export function emptyMasonryDoc(): MasonryDoc {
  return sanitizeMasonryDoc({ v: 1, nextId: 1, blocks: [] });
}

export function initialMasonryDoc(seed: MasonrySeed): MasonryDoc {
  const blocks: MasonryBlock[] = [];
  let n = 1;
  const id = () => `m${n++}`;
  for (const section of splitPageSections(seed.markdown ?? "")) {
    if (!section.heading && !section.body.trim()) continue;
    blocks.push({ id: id(), type: "text", heading: section.heading, body: section.body });
  }
  blocks.push({
    id: id(),
    type: "slideshow",
    slides: (seed.tiles ?? []).map((tile) => ({
      id: id(),
      image: tile.src,
      alt: tile.alt ?? "",
      title: tile.title ?? "",
      body: tile.body ?? "",
      creditLabel: "",
      creditUrl: "",
      creditDate: "",
    })),
  });
  if (seed.petition?.label && seed.petition.href) {
    blocks.push({
      id: id(),
      type: "link",
      label: seed.petition.label,
      href: seed.petition.href,
      before: seed.petition.before,
    });
  }
  if (seed.jurisdiction?.label && seed.jurisdiction.href) {
    blocks.push({
      id: id(),
      type: "link",
      label: seed.jurisdiction.label,
      href: seed.jurisdiction.href,
      before: seed.jurisdiction.before,
    });
  }
  return sanitizeMasonryDoc({ v: 1, nextId: n, blocks });
}

export function parseMasonryDoc(body: string): MasonryDoc | null {
  const trimmed = body.trimStart();
  const prefix = MASONRY_DOC_PREFIX.trim();
  if (!trimmed.startsWith(prefix)) return null;
  const json = trimmed.slice(prefix.length).trim();
  try {
    return sanitizeMasonryDoc(JSON.parse(json) as MasonryDoc);
  } catch {
    return null;
  }
}

export function masonryDocumentFromStored(body: string, seed: MasonrySeed): MasonryDoc {
  const parsed = parseMasonryDoc(body);
  if (parsed) return parsed;
  if (isMasonryDocument(body)) return initialMasonryDoc({ ...seed, markdown: "" });
  return initialMasonryDoc({ ...seed, markdown: body || seed.markdown || "" });
}

export function serializeMasonryDoc(doc: MasonryDoc): string {
  const raw = `${MASONRY_DOC_PREFIX}${JSON.stringify(sanitizeMasonryDoc(doc))}`;
  if (raw.length > BODY_MAX) throw new Error("This Masonry page is too long to save.");
  return raw;
}

export function prepareMasonryBody(raw: string): string {
  const doc = parseMasonryDoc(raw);
  if (!doc) throw new Error("That Masonry draft could not be read.");
  return serializeMasonryDoc(doc);
}

function withBlocks(doc: MasonryDoc, blocks: MasonryBlock[]): MasonryDoc {
  return sanitizeMasonryDoc({ ...doc, blocks });
}

export function addMasonryBlock(doc: MasonryDoc, type: MasonryBlockType, index?: number): MasonryDoc {
  const clean = sanitizeMasonryDoc(doc);
  if (clean.blocks.length >= MAX_BLOCKS) return clean;
  const block = blankMasonryBlock(type, `m${clean.nextId}`);
  const at = index == null ? clean.blocks.length : Math.max(0, Math.min(clean.blocks.length, index));
  const blocks = [...clean.blocks.slice(0, at), block, ...clean.blocks.slice(at)];
  return sanitizeMasonryDoc({ v: 1, nextId: clean.nextId + 1, blocks });
}

export function removeMasonryBlock(doc: MasonryDoc, id: string): MasonryDoc {
  const clean = sanitizeMasonryDoc(doc);
  return withBlocks(
    clean,
    clean.blocks.filter((block) => block.id !== id),
  );
}

export function moveMasonryBlock(doc: MasonryDoc, id: string, direction: "up" | "down"): MasonryDoc {
  const clean = sanitizeMasonryDoc(doc);
  const blocks = clean.blocks.map(cloneBlock);
  const index = blocks.findIndex((block) => block.id === id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= blocks.length) return clean;
  const [row] = blocks.splice(index, 1);
  blocks.splice(target, 0, row);
  return withBlocks(clean, blocks);
}

export function updateMasonryBlock(
  doc: MasonryDoc,
  id: string,
  patch: Partial<Omit<MasonryTextBlock, "id" | "type">> &
    Partial<Omit<MasonryImageBlock, "id" | "type">> &
    Partial<Omit<MasonryLinkBlock, "id" | "type">> &
    Partial<Omit<MasonryCalloutBlock, "id" | "type">>,
): MasonryDoc {
  const clean = sanitizeMasonryDoc(doc);
  return withBlocks(
    clean,
    clean.blocks.map((block) => {
      if (block.id !== id || block.type === "slideshow") return cloneBlock(block);
      return cloneBlock({ ...block, ...patch, id: block.id, type: block.type } as MasonryBlock);
    }),
  );
}

function mapSlideshow(
  doc: MasonryDoc,
  blockId: string,
  map: (block: MasonrySlideshowBlock) => MasonrySlideshowBlock,
): MasonryDoc {
  const clean = sanitizeMasonryDoc(doc);
  return withBlocks(
    clean,
    clean.blocks.map((block) => (block.id === blockId && block.type === "slideshow" ? map(block) : cloneBlock(block))),
  );
}

export function addMasonrySlide(doc: MasonryDoc, blockId: string): MasonryDoc {
  const clean = sanitizeMasonryDoc(doc);
  const block = clean.blocks.find((item) => item.id === blockId && item.type === "slideshow");
  if (!block || block.type !== "slideshow" || block.slides.length >= MAX_SLIDES) return clean;
  const slide = blankMasonrySlide(`m${clean.nextId}`);
  return sanitizeMasonryDoc({
    v: 1,
    nextId: clean.nextId + 1,
    blocks: clean.blocks.map((item) =>
      item.id === blockId && item.type === "slideshow"
        ? { ...item, slides: [...item.slides, slide] }
        : cloneBlock(item),
    ),
  });
}

export function removeMasonrySlide(doc: MasonryDoc, blockId: string, slideId: string): MasonryDoc {
  return mapSlideshow(doc, blockId, (block) => ({
    ...block,
    slides: block.slides.filter((slide) => slide.id !== slideId),
  }));
}

export function moveMasonrySlide(
  doc: MasonryDoc,
  blockId: string,
  slideId: string,
  direction: "up" | "down",
): MasonryDoc {
  return mapSlideshow(doc, blockId, (block) => {
    const slides = block.slides.map(cloneSlide);
    const index = slides.findIndex((slide) => slide.id === slideId);
    const target = direction === "up" ? index - 1 : index + 1;
    if (index < 0 || target < 0 || target >= slides.length) return block;
    const [row] = slides.splice(index, 1);
    slides.splice(target, 0, row);
    return { ...block, slides };
  });
}

export function updateMasonrySlide(
  doc: MasonryDoc,
  blockId: string,
  slideId: string,
  patch: Partial<Omit<MasonrySlide, "id">>,
): MasonryDoc {
  return mapSlideshow(doc, blockId, (block) => ({
    ...block,
    slides: block.slides.map((slide) => (slide.id === slideId ? { ...slide, ...patch, id: slide.id } : cloneSlide(slide))),
  }));
}

/** Point one image or slide at a file that is stored with the draft, not on the public site. */
export function markMasonryPending(doc: MasonryDoc, id: string): MasonryDoc {
  const token = `pending:${id}`;
  return sanitizeMasonryDoc({
    ...doc,
    blocks: doc.blocks.map((block) => {
      if (block.id === id && block.type === "image") return { ...block, image: token };
      if (block.type === "slideshow") {
        return {
          ...block,
          slides: block.slides.map((slide) => (slide.id === id ? { ...slide, image: token } : slide)),
        };
      }
      return block;
    }),
  });
}

export function rewriteMasonryImages(doc: MasonryDoc, mapImage: (src: string) => string): MasonryDoc {
  return sanitizeMasonryDoc({
    ...doc,
    blocks: doc.blocks.map((block) => {
      if (block.type === "image") return { ...block, image: mapImage(block.image) };
      if (block.type === "slideshow") {
        return {
          ...block,
          slides: block.slides.map((slide) => ({ ...slide, image: mapImage(slide.image) })),
        };
      }
      return block;
    }),
  });
}

/** Public render never requests an officer-only draft image. */
export function masonryForVisitors(doc: MasonryDoc): MasonryDoc {
  return rewriteMasonryImages(doc, (src) => (src.startsWith("pending:") ? "" : src));
}

export function masonryPendingIds(doc: MasonryDoc): string[] {
  const ids: string[] = [];
  for (const block of doc.blocks) {
    if (block.type === "image" && block.image.startsWith("pending:")) ids.push(block.image.slice("pending:".length));
    if (block.type === "slideshow") {
      for (const slide of block.slides) {
        if (slide.image.startsWith("pending:")) ids.push(slide.image.slice("pending:".length));
      }
    }
  }
  return ids;
}

export function masonryCredit(input: {
  caption?: string;
  creditLabel?: string;
  creditUrl?: string;
  creditDate?: string;
}): ImageCredit {
  return composeImageCredit({
    description: input.caption ?? "",
    sourceLabel: input.creditLabel ?? "",
    sourceUrl: input.creditUrl ?? "",
    date: input.creditDate,
  });
}

export function masonryDocSummary(body: string): string | null {
  const doc = parseMasonryDoc(body);
  if (!doc) return null;
  const lines: string[] = [];
  for (const block of doc.blocks) {
    if (block.type === "text") lines.push([block.heading && `## ${block.heading}`, block.body].filter(Boolean).join("\n\n"));
    if (block.type === "image") lines.push(block.caption || block.alt || "Image");
    if (block.type === "link") lines.push([block.before, block.label].filter(Boolean).join(" "));
    if (block.type === "callout") lines.push([block.title && `## ${block.title}`, block.body].filter(Boolean).join("\n\n"));
    if (block.type === "slideshow") {
      lines.push(`Slideshow, ${block.slides.length} ${block.slides.length === 1 ? "slide" : "slides"}`);
      for (const slide of block.slides) {
        lines.push([slide.title, slide.body].filter(Boolean).join("\n\n") || "Slide");
      }
    }
  }
  return lines.filter(Boolean).join("\n\n") || "This Masonry draft has no blocks.";
}

export function readPendingImageMap(extraJson: string): Record<string, string> {
  try {
    const extra = JSON.parse(extraJson) as { pendingImages?: unknown };
    const raw =
      typeof extra.pendingImages === "string"
        ? (JSON.parse(extra.pendingImages) as unknown)
        : extra.pendingImages;
    if (!raw || typeof raw !== "object") return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (!ID_RE.test(key) || typeof value !== "string") continue;
      const name = value.split(/[/\\]/).pop() ?? "";
      if (!/^[a-z0-9][a-z0-9._-]*\.(jpg|jpeg|png|webp|gif)$/i.test(name)) continue;
      out[key] = name;
    }
    return out;
  } catch {
    return {};
  }
}
