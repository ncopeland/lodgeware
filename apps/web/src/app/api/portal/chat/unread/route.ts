import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { getLodge } from "@/lib/tenant";
import { countUnreadChatMessages } from "@/lib/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSession();
  if (!session?.user?.email) {
    return NextResponse.json({ count: 0 }, { status: 401 });
  }
  const lodge = await getLodge();
  const count = await countUnreadChatMessages({
    lodgeId: lodge.id,
    userEmail: session.user.email,
    role: session.user.role,
  });
  return NextResponse.json({ count });
}
