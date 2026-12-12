import { createHmac, timingSafeEqual } from "node:crypto";
import { isPetitionPdfTokenShape } from "@/lib/petition-pdf-link";

/** How long a petitioner's prefilled-PDF link keeps working. */
export const PETITION_PDF_TOKEN_TTL_SEC = 30 * 24 * 60 * 60;

const ID_RE = /^[a-zA-Z0-9]{8,40}$/;

function pdfSecret(): string {
  return process.env.NEXTAUTH_SECRET?.trim() || "lodgeware-dev-petition-pdf";
}

function sign(payload: string, secret = pdfSecret()): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function signaturesMatch(actual: string, expected: string): boolean {
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Unguessable capability for one petition submission.
 * The id is inside the token, but the HMAC is what authorizes the download.
 * Returns null when the id cannot be encoded safely.
 */
export function mintPetitionPdfToken(
  submissionId: string,
  nowMs = Date.now(),
): string | null {
  if (!ID_RE.test(submissionId)) return null;
  const exp = Math.floor(nowMs / 1000) + PETITION_PDF_TOKEN_TTL_SEC;
  const payload = `${submissionId}.${exp}`;
  return `${payload}.${sign(payload)}`;
}

export function verifyPetitionPdfToken(
  token: string | null | undefined,
  nowMs = Date.now(),
):
  | { ok: true; submissionId: string; exp: number }
  | { ok: false; reason: "malformed" | "bad-signature" | "expired" } {
  const raw = (token ?? "").trim();
  if (!isPetitionPdfTokenShape(raw)) return { ok: false, reason: "malformed" };
  const [submissionId, expStr, sig] = raw.split(".");
  const payload = `${submissionId}.${expStr}`;
  if (!signaturesMatch(sig, sign(payload))) {
    return { ok: false, reason: "bad-signature" };
  }
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(nowMs / 1000)) {
    return { ok: false, reason: "expired" };
  }
  return { ok: true, submissionId, exp };
}
