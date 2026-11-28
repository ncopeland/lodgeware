import { NextResponse } from "next/server";
import {
  clientIp,
  mintContactTicket,
  verifyTurnstile,
} from "@/lib/turnstile";

export const runtime = "nodejs";

/**
 * Tiny preflight: burn the Turnstile token immediately, return a short-lived
 * HMAC ticket. The heavy /api/contact multipart upload then uses the ticket
 * so a slow attachment transfer can't expire the Turnstile response (ifiss).
 */
export async function POST(req: Request) {
  const ip = clientIp(req) ?? "unknown";
  let token: string | null = null;
  const ct = req.headers.get("content-type") || "";
  try {
    if (ct.includes("application/json")) {
      const body = (await req.json()) as {
        "cf-turnstile-response"?: string;
        turnstileToken?: string;
      };
      token =
        String(body["cf-turnstile-response"] || body.turnstileToken || "") ||
        null;
    } else {
      const fd = await req.formData();
      token =
        String(
          fd.get("cf-turnstile-response") || fd.get("turnstileToken") || ""
        ) || null;
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid request" },
      { status: 400 }
    );
  }

  const captcha = await verifyTurnstile(token, ip === "unknown" ? null : ip);
  if (!captcha.ok) {
    return NextResponse.json(
      { ok: false, error: captcha.message },
      { status: 422 }
    );
  }

  return NextResponse.json({
    ok: true,
    ticket: mintContactTicket(300),
  });
}
