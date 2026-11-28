import { NextResponse } from "next/server";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { isSisecAvailable, listPendingForOfficer } from "@/lib/sisec";

export const dynamic = "force-dynamic";

export async function GET() {
  const officer = await getOfficerOrNull();
  if (!officer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!(await isSisecAvailable())) {
    return NextResponse.json({ error: "SISec is not available" }, { status: 404 });
  }
  const proposals = await listPendingForOfficer(officer);
  return NextResponse.json({ proposals });
}
