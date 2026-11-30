import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requirePushMember } from "@/lib/push-member";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const ctx = await requirePushMember(true);
  if ("error" in ctx) return ctx.error;
  const subscribed =
    (await prisma.pushSubscription.count({
      where: { lodgeId: ctx.lodge.id, userId: ctx.user.id },
    })) > 0;
  return NextResponse.json({
    module: true,
    configured: ctx.configured,
    subscribed,
    vapidPublicKey: ctx.publicKey,
  });
}
