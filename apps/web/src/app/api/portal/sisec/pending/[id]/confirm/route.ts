import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { confirmPending, isSisecAvailable } from "@/lib/sisec";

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
    const proposal = await confirmPending(officer, id);
    revalidatePath("/history");
    revalidatePath("/what-is-masonry");
    revalidatePath("/gallery");
    revalidatePath("/calendar");
    revalidatePath("/portal/site");
    revalidatePath("/portal/sisec");
    revalidatePath("/portal/ledger");
    revalidatePath("/", "layout");
    return NextResponse.json({ ok: true, proposal });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Confirm failed" },
      { status: 400 },
    );
  }
}
