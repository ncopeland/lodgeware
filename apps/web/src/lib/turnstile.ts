import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** One-shot tickets so big attachment uploads don't re-hit Turnstile mid-transfer. */
const usedTickets = new Set<string>();

function ticketSecret(): string {
  return (
    process.env.NEXTAUTH_SECRET?.trim() ||
    process.env.TURNSTILE_SECRET?.trim() ||
    "lodgeware-dev-ticket"
  );
}

export function turnstileEnabled(): boolean {
  return Boolean(process.env.TURNSTILE_SECRET?.trim());
}

export function turnstileSiteKey(): string | undefined {
  return (
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ||
    process.env.TURNSTILE_SITE_KEY?.trim() ||
    undefined
  );
}

export async function verifyTurnstile(
  token: string | null | undefined,
  remoteIp?: string | null
): Promise<{ ok: true } | { ok: false; message: string }> {
  // Turnstile is optional bring-your-own-key. If no secret is set, skip captcha
  // in every environment so a self-hosted lodge still receives contact mail.
  if (!turnstileEnabled()) {
    return { ok: true };
  }

  const t = (token ?? "").trim();
  if (!t) return { ok: false, message: "Please complete the security check" };

  const body = new URLSearchParams();
  body.set("secret", process.env.TURNSTILE_SECRET!);
  body.set("response", t);
  if (remoteIp) body.set("remoteip", remoteIp);

  try {
    const res = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as {
      success?: boolean;
      "error-codes"?: string[];
    };
    if (!data.success) {
      return {
        ok: false,
        message: "Security check failed — refresh and try again",
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, message: "Captcha verification unavailable" };
  }
}

/** Mint after a successful Turnstile verify (tiny preflight). Default 5 min. */
export function mintContactTicket(ttlSec = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const nonce = randomBytes(16).toString("hex");
  const payload = `${exp}.${nonce}`;
  const sig = createHmac("sha256", ticketSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function consumeContactTicket(
  ticket: string | null | undefined
): { ok: true } | { ok: false; message: string } {
  if (!turnstileEnabled()) return { ok: true };
  const t = (ticket ?? "").trim();
  if (!t) return { ok: false, message: "Please complete the security check" };

  const parts = t.split(".");
  if (parts.length !== 3) {
    return { ok: false, message: "Security check expired — try again" };
  }
  const [expStr, nonce, sig] = parts;
  const payload = `${expStr}.${nonce}`;
  const expect = createHmac("sha256", ticketSecret())
    .update(payload)
    .digest("base64url");
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expect);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { ok: false, message: "Security check expired — try again" };
    }
  } catch {
    return { ok: false, message: "Security check expired — try again" };
  }

  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return {
      ok: false,
      message: "Security check expired during upload — try again",
    };
  }
  if (usedTickets.has(t)) {
    return { ok: false, message: "Security check already used — try again" };
  }
  usedTickets.add(t);
  if (usedTickets.size > 5000) {
    const first = usedTickets.values().next().value;
    if (first) usedTickets.delete(first);
  }
  return { ok: true };
}

/**
 * Prefer one-shot ticket (from /api/contact/prepare) so attachment uploads
 * don't fail when the Turnstile token expires mid-transfer (ifiss bug).
 */
export async function verifyCaptchaOrTicket(opts: {
  turnstileToken?: string | null;
  contactTicket?: string | null;
  remoteIp?: string | null;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  // Turnstile is optional bring-your-own-key. If no secret is set, skip captcha
  // in every environment so a self-hosted lodge still receives contact mail.
  if (!turnstileEnabled()) {
    return { ok: true };
  }
  if (opts.contactTicket) {
    const t = consumeContactTicket(opts.contactTicket);
    if (t.ok) return t;
    // Fall through to raw Turnstile only if ticket invalid and token present
    if (!opts.turnstileToken) return t;
  }
  return verifyTurnstile(opts.turnstileToken, opts.remoteIp);
}

export function clientIp(req: Request): string | undefined {
  const h = req.headers;
  const xf = h.get("x-forwarded-for");
  if (xf) return xf.split(",")[0]?.trim();
  return h.get("cf-connecting-ip") ?? h.get("x-real-ip") ?? undefined;
}
