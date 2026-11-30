import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge, getModules } from "@/lib/tenant";
import { isWebPushConfigured, vapidPublicKey } from "@/lib/web-push";
import { pushSubscribeDecision } from "@/lib/web-push-util";

export async function requirePushMember(allowUnconfigured: boolean) {
  const session = await getSession();
  const email = session?.user?.email?.toLowerCase() || "";
  if (!email) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  const lodge = await getLodge();
  const moduleOn = getModules(lodge).push === true;
  const configured = isWebPushConfigured();
  const user = moduleOn
    ? await prisma.user.findUnique({
        where: { lodgeId_email: { lodgeId: lodge.id, email } },
        select: { id: true, active: true },
      })
    : null;
  const decision = pushSubscribeDecision({
    hasSession: true,
    moduleOn,
    configured: allowUnconfigured ? true : configured,
    userActive: Boolean(user?.active),
  });
  if (!decision.ok || !user) {
    const status = decision.ok ? 401 : decision.status;
    const error = decision.ok ? "Unauthorized" : decision.error;
    return { error: NextResponse.json({ error }, { status }) };
  }
  return {
    lodge,
    user,
    configured,
    publicKey: configured ? vapidPublicKey() : null,
  };
}
