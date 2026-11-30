import { NextResponse } from "next/server";
import { getOfficerOrNull } from "@/lib/officer-auth";
import { isSisecAvailable, runSisecTurn } from "@/lib/sisec";
import { rateLimitSisec } from "@/lib/sisec-rate-limit";
import { AttachmentError, prepareAttachments, type RawAttachment } from "@/lib/sisec-attachments";
import { recordSisecTurn, SisecHistoryError } from "@/lib/sisec-history";
import { SISEC_THREAD_COOKIE } from "@/lib/sisec-transcript";

export const dynamic = "force-dynamic";

const THREAD_COOKIE = {
  path: "/",
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 400,
  httpOnly: false,
};

type Incoming = RawAttachment & { thumb?: unknown };

function latestUserText(body: {
  content?: unknown;
  messages?: { role?: string; content?: string }[];
} | null): string {
  if (typeof body?.content === "string") return body.content;
  const messages = body?.messages || [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role === "user" && typeof message.content === "string") return message.content;
  }
  return "";
}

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
    threadId?: unknown;
    content?: unknown;
    messages?: { role?: string; content?: string }[];
    attachments?: Incoming[];
  } | null;
  let attachments;
  try {
    attachments = prepareAttachments(body?.attachments);
  } catch (e) {
    const msg = e instanceof AttachmentError || e instanceof Error ? e.message : "Attachment rejected";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  const threadId = typeof body?.threadId === "string" && body.threadId ? body.threadId : null;
  try {
    const result = await recordSisecTurn(
      officer,
      {
        threadId,
        content: latestUserText(body),
        attachments,
        thumbs: (body?.attachments || []).map((item) => ({ name: item.name, dataUrl: item.thumb })),
      },
      (messages) => runSisecTurn(officer, messages),
    );
    const res = NextResponse.json({
      text: result.text,
      proposals: result.proposals,
      remaining: limit.remaining,
      persisted: result.persisted,
      thread: result.thread,
      userMessage: result.userMessage,
      assistantMessage: result.assistantMessage,
    });
    if (result.persisted && result.thread) {
      res.cookies.set(SISEC_THREAD_COOKIE, result.thread.id, THREAD_COOKIE);
    }
    return res;
  } catch (e) {
    if (e instanceof SisecHistoryError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    const msg = e instanceof Error ? e.message : "SISec failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
