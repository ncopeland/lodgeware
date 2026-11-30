import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePushMember } from "@/lib/push-member";
import { parseSubscription } from "@/lib/web-push-util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const ctx = await requirePushMember(false);
  if ("error" in ctx) return ctx.error;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = parseSubscription(body);
  if (!parsed) {
    return NextResponse.json({ error: "Invalid subscription" }, { status: 400 });
  }
  const ua = req.headers.get("user-agent")?.slice(0, 240) || null;
  await prisma.pushSubscription.upsert({
    where: { endpoint: parsed.endpoint },
    create: {
      lodgeId: ctx.lodge.id,
      userId: ctx.user.id,
      endpoint: parsed.endpoint,
      p256dh: parsed.p256dh,
      auth: parsed.auth,
      userAgent: ua,
    },
    update: {
      lodgeId: ctx.lodge.id,
      userId: ctx.user.id,
      p256dh: parsed.p256dh,
      auth: parsed.auth,
      userAgent: ua,
    },
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const ctx = await requirePushMember(false);
  if ("error" in ctx) return ctx.error;
  let endpoint = "";
  try {
    const body = (await req.json()) as { endpoint?: string };
    endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
  } catch {
    endpoint = "";
  }
  if (endpoint) {
    await prisma.pushSubscription.deleteMany({
      where: { lodgeId: ctx.lodge.id, userId: ctx.user.id, endpoint },
    });
  } else {
    await prisma.pushSubscription.deleteMany({
      where: { lodgeId: ctx.lodge.id, userId: ctx.user.id },
    });
  }
  return NextResponse.json({ ok: true });
}
