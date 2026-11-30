import { NextResponse } from "next/server";
import { tmpdir } from "os";
import path from "path";
import { mkdtemp, readFile, rm } from "fs/promises";
import { getSession } from "@/lib/auth";
import { getLodge } from "@/lib/tenant";
import { exportLodge } from "@/lib/lodge-archive";
import { hasAdminPowers } from "@/lib/roles";

export const dynamic = "force-dynamic";

/** Admin-only download of this lodge's portable archive. */
export async function GET() {
  const session = await getSession();
  if (!session?.user || !hasAdminPowers(session.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const lodge = await getLodge();
  if (session.user.lodgeId && session.user.lodgeId !== lodge.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const dir = await mkdtemp(path.join(tmpdir(), "lodgeware-admin-export-"));
  const out = path.join(dir, `${lodge.slug}.tgz`);
  try {
    await exportLodge({
      lodgeIdOrSlug: lodge.id,
      outFile: out,
      includeAuth: false,
    });
    const buf = await readFile(out);
    const filename = `${lodge.slug}-lodgeware-export.tgz`;
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
