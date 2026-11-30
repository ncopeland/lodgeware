/**
 * Officer attachments for one SISec turn.
 * They are model input only. Nothing here writes the gallery or a public page.
 */
export const MAX_ATTACHMENTS = 5;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_TEXT_BYTES = 400_000;
export const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

const IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const TEXT_EXT = new Set(["txt", "md", "csv", "qif", "ofx", "qfx", "json"]);

export type PreparedAttachment =
  | { kind: "image"; name: string; mime: string; data: string }
  | { kind: "text"; name: string; mime: string; text: string };

export type RawAttachment = { name?: unknown; mime?: unknown; data?: unknown };

export class AttachmentError extends Error {}

export function attachmentExt(name: string): string {
  const base = name.split(/[/\\]/).pop() || name;
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot + 1).toLowerCase() : "";
}

export function safeAttachmentName(name: string): string {
  const base = (name.split(/[/\\]/).pop() || "attachment").replace(/[^\w.\- ()]+/g, "_").slice(0, 120);
  return base || "attachment";
}

function decodeBase64(data: string): Buffer {
  const clean = data.replace(/^data:[^;]+;base64,/, "").replace(/\s/g, "");
  if (!clean || !/^[A-Za-z0-9+/=]+$/.test(clean)) {
    throw new AttachmentError("An attachment was not valid base64.");
  }
  return Buffer.from(clean, "base64");
}

function sniffImage(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") return "image/png";
  if (buf.length >= 6 && (buf.subarray(0, 6).toString("ascii") === "GIF87a" || buf.subarray(0, 6).toString("ascii") === "GIF89a")) {
    return "image/gif";
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

const MAX_THUMB_CHARS = 32_000;
const MAX_THUMB_BYTES = 24 * 1024;

/** A small JPEG/PNG/GIF/WebP data URL safe to keep in chat history. Full photos are rejected. */
export function compactImageDataUrl(dataUrl: string): string | undefined {
  const trimmed = dataUrl.trim();
  if (!trimmed || trimmed.length > MAX_THUMB_CHARS) return;
  const match = /^data:(image\/(?:jpeg|png|gif|webp));base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (!match) return;
  const buf = Buffer.from(match[2], "base64");
  if (!buf.length || buf.length > MAX_THUMB_BYTES) return;
  const sniffed = sniffImage(buf);
  if (!sniffed || sniffed !== match[1]) return;
  return `data:${sniffed};base64,${buf.toString("base64")}`;
}

function explainUnsupported(name: string, mime: string, ext: string): string {
  if (mime === "image/heic" || mime === "image/heif" || ext === "heic" || ext === "heif") {
    return `${name} is a HEIC photo. This lodge's AI cannot read HEIC. Take the photo again as JPEG, or export a JPEG.`;
  }
  if (mime === "application/pdf" || ext === "pdf") {
    return `${name} is a PDF. SISec cannot send PDFs to the configured AI. Paste the text, or attach a .txt, .csv, .qif, or .ofx file.`;
  }
  return `${name} (${mime || ext || "unknown type"}) cannot be sent to this lodge's AI. Use a JPEG, PNG, WebP, GIF, or a text file (.txt, .csv, .qif, .ofx).`;
}

export function prepareAttachments(raw: RawAttachment[] | undefined): PreparedAttachment[] {
  if (!raw?.length) return [];
  if (raw.length > MAX_ATTACHMENTS) {
    throw new AttachmentError(`Attach at most ${MAX_ATTACHMENTS} files.`);
  }
  let total = 0;
  const out: PreparedAttachment[] = [];
  for (const item of raw) {
    const name = safeAttachmentName(String(item.name || "attachment"));
    const mime = String(item.mime || "").split(";")[0].trim().toLowerCase();
    const ext = attachmentExt(name);
    if (typeof item.data !== "string" || !item.data) {
      throw new AttachmentError(`${name} was empty.`);
    }
    const buf = decodeBase64(item.data);
    total += buf.length;
    if (total > MAX_TOTAL_BYTES) {
      throw new AttachmentError("Those attachments are larger than 8 MB together.");
    }
    const sniffed = sniffImage(buf);
    const wantsImage = IMAGE_MIME.has(mime) || sniffed !== null || ["jpg", "jpeg", "png", "gif", "webp"].includes(ext);
    if (wantsImage || mime.startsWith("image/")) {
      if (!sniffed) {
        throw new AttachmentError(explainUnsupported(name, mime, ext));
      }
      if (buf.length > MAX_IMAGE_BYTES) {
        throw new AttachmentError(`${name} is larger than 4 MB.`);
      }
      out.push({ kind: "image", name, mime: sniffed, data: buf.toString("base64") });
      continue;
    }
    if (TEXT_EXT.has(ext) || mime.startsWith("text/") || mime === "application/json" || mime === "application/x-ofx" || mime === "application/vnd.intu.qfx") {
      if (buf.length > MAX_TEXT_BYTES) {
        throw new AttachmentError(`${name} is larger than ${Math.round(MAX_TEXT_BYTES / 1000)} KB of text.`);
      }
      if (buf.includes(0)) {
        throw new AttachmentError(`${name} does not look like text, so it was not sent to the AI.`);
      }
      const text = buf.toString("utf8");
      out.push({ kind: "text", name, mime: mime || "text/plain", text });
      continue;
    }
    throw new AttachmentError(explainUnsupported(name, mime, ext));
  }
  return out;
}

export function providerContent(message: {
  role: "user" | "assistant";
  content: string;
  attachments?: PreparedAttachment[];
}): string | unknown[] {
  const attachments = message.role === "user" ? message.attachments ?? [] : [];
  if (!attachments.length) return message.content;
  const chunks: string[] = [];
  const written = message.content.trim();
  chunks.push(
    written ||
      "The officer sent attachments and no written message. Attachments are input only. Do not publish them.",
  );
  const blocks: unknown[] = [];
  for (const a of attachments) {
    if (a.kind === "text") {
      chunks.push(`Attached file ${a.name} (text the officer supplied; not yet imported or published):\n${a.text}`);
    }
  }
  blocks.push({ type: "text", text: chunks.join("\n\n") });
  for (const a of attachments) {
    if (a.kind === "image") {
      blocks.push({
        type: "image_url",
        image_url: { url: `data:${a.mime};base64,${a.data}` },
      });
    }
  }
  return blocks;
}
