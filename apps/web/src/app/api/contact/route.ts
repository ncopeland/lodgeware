import { NextResponse } from "next/server";
import { parseContactAttachments } from "@/lib/contact-attachments";
import { VISITOR_MAIL_UNAVAILABLE, mailConfigured, mailUnconfiguredMessage, sendContactMail } from "@/lib/mail";
import { clientIp, verifyCaptchaOrTicket } from "@/lib/turnstile";

export const runtime = "nodejs";

export const maxDuration = 60;

const recent = new Map<string, number>();

function throttled(ip: string): boolean {
  const now = Date.now();
  const last = recent.get(ip) ?? 0;
  if (now - last < 30_000) return true;
  recent.set(ip, now);
  if (recent.size > 2000) {
    const first = recent.keys().next().value;
    if (first) recent.delete(first);
  }
  return false;
}

export async function POST(req: Request) {
  const ip = clientIp(req) ?? "unknown";
  if (throttled(ip)) {
    return NextResponse.json(
      { ok: false, error: "Please wait a moment and try again" },
      { status: 429 }
    );
  }

  const fd = await req.formData();

  if (String(fd.get("company_url") || "").trim()) {
    return NextResponse.json({ ok: true });
  }

  const ticket = String(fd.get("contact_ticket") || "") || null;
  const token =
    String(fd.get("cf-turnstile-response") || fd.get("turnstileToken") || "") ||
    null;
  const captcha = await verifyCaptchaOrTicket({
    contactTicket: ticket,
    turnstileToken: token,
    remoteIp: ip === "unknown" ? null : ip,
  });
  if (!captcha.ok) {
    return NextResponse.json(
      { ok: false, error: captcha.message },
      { status: 422 }
    );
  }

  const name = String(fd.get("name") || "").trim();
  const email = String(fd.get("email") || "").trim();
  const phone = String(fd.get("phone") || "").trim();
  const message = String(fd.get("message") || "").trim();

  if (!name || !email || !message) {
    return NextResponse.json(
      { ok: false, error: "Name, email, and message are required" },
      { status: 422 }
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json(
      { ok: false, error: "Enter a valid email" },
      { status: 422 }
    );
  }
  if (message.length > 5000 || name.length > 120 || phone.length > 40) {
    return NextResponse.json(
      { ok: false, error: "Message too long" },
      { status: 422 }
    );
  }

  const parsed = await parseContactAttachments(fd);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.message }, { status: 422 });
  }

  if (!mailConfigured()) {
    console.error("contact mail skipped:", mailUnconfiguredMessage());
    return NextResponse.json(
      { ok: false, error: VISITOR_MAIL_UNAVAILABLE },
      { status: 503 },
    );
  }

  try {
    await sendContactMail({
      name,
      email,
      phone: phone || undefined,
      message,
      ip,
      ua: req.headers.get("user-agent") ?? undefined,
      attachments: parsed.attachments,
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("contact mail failed", e);
    const detail = e instanceof Error ? e.message : "";
    const unconfigured = detail.includes("not configured");
    return NextResponse.json(
      {
        ok: false,
        error: unconfigured
          ? VISITOR_MAIL_UNAVAILABLE
          : "Could not send — try again shortly",
      },
      { status: unconfigured ? 503 : 502 },
    );
  }
}
