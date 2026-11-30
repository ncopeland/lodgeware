import { NextResponse } from "next/server";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { prisma } from "@/lib/db";
import {
  MinutesListenError,
  activeRecording,
  startMinutesRecording,
  stopMinutesRecording,
} from "@/lib/minutes-listen";

export const dynamic = "force-dynamic";

export async function GET() {
  const officer = await getOfficerOrNull();
  if (!officer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const row = await activeRecording(officer.lodgeId);
  return NextResponse.json({ recording: row });
}

export async function POST(req: Request) {
  const officer = await getOfficerOrNull();
  if (!officer) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  const user = await prisma.user.findUnique({ where: { id: officer.userId } });
  try {
    if (body.action === "stop") {
      const row = await stopMinutesRecording(officer);
      return NextResponse.json({ recording: row });
    }
    if (body.action === "start") {
      const row = await startMinutesRecording(officer, user?.name ?? null);
      return NextResponse.json({ recording: row });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    const status = e instanceof MinutesListenError ? e.status : 400;
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Request failed" },
      { status },
    );
  }
}
