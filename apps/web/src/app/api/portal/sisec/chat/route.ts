import { NextResponse } from "next/server";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { isSisecAvailable, runSisecTurn, type SisecTurnMessage } from "@/lib/sisec";
import { rateLimitSisec } from "@/lib/sisec-rate-limit";
import { AttachmentError, prepareAttachments, type RawAttachment } from "@/lib/sisec-attachments";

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
    attachments?: RawAttachment[];
  } | null;
  let attachments;
  try {
    attachments = prepareAttachments(body?.attachments);
  } catch (e) {
    const msg = e instanceof AttachmentError || e instanceof Error ? e.message : "Attachment rejected";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  const messages: SisecTurnMessage[] = (body?.messages || [])
    .filter(
      (m) =>
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string",
    )
    .slice(-16)
    .map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content!.trim().slice(0, 8000),
    }))
    .filter((m, i, arr) => m.content.length > 0 || (i === arr.length - 1 && attachments.length > 0));
  if (!messages.length || messages[messages.length - 1]?.role !== "user") {
    return NextResponse.json(
      { error: attachments.length ? "A user message is required" : "Write a message or add a file." },
      { status: 400 },
    );
  }
  if (attachments.length) {
    messages[messages.length - 1] = { ...messages[messages.length - 1], attachments };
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
