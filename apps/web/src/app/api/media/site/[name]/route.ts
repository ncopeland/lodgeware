import { readFile, stat } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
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
  _req: Request,
  ctx: { params: Promise<{ name: string }> },
) {
  const { name: raw } = await ctx.params;
  const name = path.basename(raw || "");
  if (!/^[a-z0-9][a-z0-9._-]*\.(jpg|jpeg|png|webp|gif)$/i.test(name)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const lodge = await getLodge();
  const uploadRoot = path.resolve(process.env.UPLOAD_DIR || "./uploads");
  const root = path.resolve(uploadRoot, lodge.slug, "site");
  const dest = path.resolve(root, name);
  if (!dest.startsWith(root + path.sep)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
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
