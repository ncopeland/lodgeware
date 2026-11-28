/** Shared limits for public contact-form attachments. */

export const CONTACT_ATTACH_MAX_FILES = 5;
export const CONTACT_ATTACH_MAX_BYTES = 8 * 1024 * 1024; // 8 MiB each
export const CONTACT_ATTACH_MAX_TOTAL = 12 * 1024 * 1024; // 12 MiB total

export const CONTACT_ATTACH_ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.gif,.webp,.heic,.doc,.docx,application/pdf,image/*";

const ALLOWED = new Map<string, string>([
  ["application/pdf", "pdf"],
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/gif", "gif"],
  ["image/webp", "webp"],
  ["image/heic", "heic"],
  ["image/heif", "heic"],
  [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "docx",
  ],
  ["application/msword", "doc"],
]);

const EXT_MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heic",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export type ContactAttachment = {
  filename: string;
  contentType: string;
  data: Buffer;
};

export function resolveContentType(file: {
  name: string;
  type?: string;
}): string | null {
  const raw = (file.type || "").toLowerCase().split(";")[0].trim();
  if (raw && ALLOWED.has(raw)) return raw;
  const ext = file.name.split(".").pop()?.toLowerCase() || "";
  return EXT_MIME[ext] ?? null;
}

export function sanitizeFilename(name: string): string {
  const base = name.replace(/[^\w.\- ()[\]]+/g, "_").slice(0, 120);
  return base || "attachment.bin";
}

export async function parseContactAttachments(
  fd: FormData
): Promise<
  | { ok: true; attachments: ContactAttachment[] }
  | { ok: false; message: string }
> {
  const raw = fd.getAll("attachments").filter((x): x is File => x instanceof File);
  // also accept single "attachment"
  const single = fd.get("attachment");
  if (single instanceof File && single.size > 0) raw.push(single);

  const files = raw.filter((f) => f.size > 0);
  if (files.length > CONTACT_ATTACH_MAX_FILES) {
    return {
      ok: false,
      message: `At most ${CONTACT_ATTACH_MAX_FILES} attachments`,
    };
  }

  let total = 0;
  const attachments: ContactAttachment[] = [];
  for (const f of files) {
    if (f.size > CONTACT_ATTACH_MAX_BYTES) {
      return {
        ok: false,
        message: `${f.name} is too large (max 8 MB each)`,
      };
    }
    total += f.size;
    if (total > CONTACT_ATTACH_MAX_TOTAL) {
      return { ok: false, message: "Attachments total over 12 MB" };
    }
    const contentType = resolveContentType(f);
    if (!contentType) {
      return {
        ok: false,
        message: `${f.name}: use PDF, image, or Word (.doc/.docx)`,
      };
    }
    const buf = Buffer.from(await f.arrayBuffer());
    attachments.push({
      filename: sanitizeFilename(f.name),
      contentType,
      data: buf,
    });
  }
  return { ok: true, attachments };
}
