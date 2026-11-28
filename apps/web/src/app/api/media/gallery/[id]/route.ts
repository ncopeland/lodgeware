import { readFile, stat } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id: raw } = await ctx.params;
  const name = path.basename(raw || "");
  if (!/^[a-z0-9]+\.(jpg|jpeg|png|webp|gif)$/i.test(name)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const itemId = name.replace(/\.[^.]+$/, "");
  const lodge = await getLodge();
  const item = await prisma.galleryItem.findFirst({
    where: { id: itemId, lodgeId: lodge.id },
  });
  if (!item || item.imagePath !== `/api/media/gallery/${name}`) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const uploadRoot = path.resolve(process.env.UPLOAD_DIR || "./uploads");
  const root = path.resolve(uploadRoot, lodge.slug, "gallery");
  const original = path.resolve(root, name);
  const thumb = path.resolve(root, "thumbs", name);
  if (!original.startsWith(root + path.sep) || !thumb.startsWith(root + path.sep)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const wantThumb = new URL(req.url).searchParams.get("thumb") === "1";
  let dest = original;
  if (wantThumb) {
    try {
      await stat(thumb);
      dest = thumb;
    } catch {
      dest = original;
    }
  }
  try {
    await stat(dest);
    const buf = await readFile(dest);
    const ext = path.extname(name).toLowerCase();
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": TYPES[ext] || "application/octet-stream",
        "Cache-Control": "public, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
