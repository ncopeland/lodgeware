import { NextResponse } from "next/server";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { isSisecAvailable } from "@/lib/sisec";
import { getSisecThread } from "@/lib/sisec-history";
import { SISEC_THREAD_COOKIE } from "@/lib/sisec-transcript";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const officer = await getOfficerOrNull();
  if (!officer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!(await isSisecAvailable())) {
    return NextResponse.json({ error: "SISec is not available" }, { status: 404 });
  }
  const { id } = await ctx.params;
  const full = await getSisecThread(officer, id);
  if (!full) return NextResponse.json({ error: "That chat was not found." }, { status: 404 });
  const res = NextResponse.json({ thread: full.thread, messages: full.messages });
  res.cookies.set(SISEC_THREAD_COOKIE, full.thread.id, {
    path: "/",
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 400,
    httpOnly: false,
  });
  return res;
}
