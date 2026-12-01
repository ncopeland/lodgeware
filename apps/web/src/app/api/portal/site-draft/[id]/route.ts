import { readFile, stat } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getSiteEditorOrNull } from "@/lib/officer-auth";
import { uploadRoot } from "@/lib/public-content";
import { readPendingImageMap } from "@/lib/masonry-document";
import { canUsePageEditMode } from "@/lib/site-regions";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

/** Staged replacement image. Officers only. Not the public gallery URL. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const officer = await getSiteEditorOrNull();
  if (!officer || !canUsePageEditMode(officer.role, officer.canEditSite)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  if (!/^[a-z0-9]+$/i.test(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const draft = await prisma.siteRegionDraft.findFirst({
    where: { id, lodgeId: officer.lodgeId, status: "draft" },
  });
  if (!draft) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const part = new URL(req.url).searchParams.get("part") || "";
  let filename = "";
  if (part) {
    if (!/^m[1-9][0-9]{0,5}$/.test(part)) return NextResponse.json({ error: "Not found" }, { status: 404 });
    filename = readPendingImageMap(draft.extraJson)[part] || "";
  } else {
    try {
      filename = String((JSON.parse(draft.extraJson) as { pendingFile?: string }).pendingFile || "");
    } catch {
      filename = "";
    }
  }
  if (!filename) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const lodge = await prisma.lodge.findUnique({ where: { id: officer.lodgeId } });
  if (!lodge) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const root = path.resolve(uploadRoot(), lodge.slug, "gallery", "drafts");
  const dest = path.resolve(root, path.basename(filename));
  if (!dest.startsWith(root + path.sep)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    await stat(dest);
    const buf = await readFile(dest);
    const ext = path.extname(dest).toLowerCase();
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": TYPES[ext] || "application/octet-stream",
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
