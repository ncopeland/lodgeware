import { readFile, stat } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { siteBaseUrl } from "@/lib/site-url";

export const dynamic = "force-dynamic";

function contentTypeFor(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".doc")) return "application/msword";
  if (lower.endsWith(".docx")) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (lower.endsWith(".txt")) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session?.user) {
    const base = siteBaseUrl();
    return NextResponse.redirect(
      new URL("/login?callbackUrl=/portal/bylaws", base),
    );
  }

  const { id } = await ctx.params;
  const lodge = await getLodge();
  const doc = await prisma.lodgeDocument.findFirst({
    where: { id, lodgeId: lodge.id },
  });
  if (!doc) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const uploadRoot = path.resolve(process.env.UPLOAD_DIR || "./uploads");
  const resolved = path.resolve(doc.filePath);
  if (!resolved.startsWith(uploadRoot + path.sep) && resolved !== uploadRoot) {
    return NextResponse.json({ error: "Invalid path" }, { status: 400 });
  }

  try {
    await stat(resolved);
    const buf = await readFile(resolved);
    const download = new URL(req.url).searchParams.get("download") === "1";
    const disposition = download ? "attachment" : "inline";
    const safeName = doc.fileName.replace(/[^\w.\- ()]+/g, "_");
    return new NextResponse(buf, {
      headers: {
        "Content-Type": contentTypeFor(doc.fileName),
        "Content-Length": String(buf.length),
        "Content-Disposition": `${disposition}; filename="${safeName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "File missing" }, { status: 404 });
  }
}
