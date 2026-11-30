import { NextResponse } from "next/server";
import { requirePushMember } from "@/lib/push-member";
import { sendPushToUser } from "@/lib/web-push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sends a test notification only to the signed-in member's own devices.
 * This is never a lodge-wide blast.
 */
export async function POST() {
  const ctx = await requirePushMember(false);
  if ("error" in ctx) return ctx.error;
  const result = await sendPushToUser({
    lodgeId: ctx.lodge.id,
    userId: ctx.user.id,
    payload: {
      title: "LodgeWare test",
      body: "Notifications are working on this device.",
      url: "/portal/notifications",
    },
  });
  return NextResponse.json({ ok: true, ...result });
}
