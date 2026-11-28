import { NextResponse } from "next/server";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { isSisecAvailable, runSisecTurn } from "@/lib/sisec";
import { rateLimitSisec } from "@/lib/sisec-rate-limit";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const officer = await getOfficerOrNull();
  if (!officer) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!(await isSisecAvailable())) {
    return NextResponse.json({ error: "SISec is not available" }, { status: 404 });
  }
  const limit = rateLimitSisec(officer.lodgeId, officer.userId);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many requests. Try again later.", retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } },
    );
  }
  const body = (await req.json().catch(() => null)) as {
    messages?: { role?: string; content?: string }[];
  } | null;
  const messages = (body?.messages || [])
    .filter(
      (m) =>
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim(),
    )
    .slice(-16)
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content!.trim().slice(0, 8000),
    }));
  if (!messages.length || messages[messages.length - 1]?.role !== "user") {
    return NextResponse.json({ error: "A user message is required" }, { status: 400 });
  }
  try {
    const result = await runSisecTurn(officer, messages);
    return NextResponse.json({
      text: result.text,
      proposals: result.proposals,
      remaining: limit.remaining,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "SISec failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
