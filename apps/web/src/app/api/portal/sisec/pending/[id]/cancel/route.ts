import { NextResponse } from "next/server";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { cancelPending, isSisecAvailable } from "@/lib/sisec";

export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const officer = await getOfficerOrNull();
  if (!officer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!(await isSisecAvailable())) {
    return NextResponse.json({ error: "SISec is not available" }, { status: 404 });
  }
  const { id } = await ctx.params;
  try {
    const proposal = await cancelPending(officer, id);
    return NextResponse.json({ ok: true, proposal });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Cancel failed" },
      { status: 400 },
    );
  }
}
