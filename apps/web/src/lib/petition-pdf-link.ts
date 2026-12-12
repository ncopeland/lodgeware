/**
 * URL helpers for a petitioner's prefilled Form No. 8.
 * No Node builtins — safe to import from client components.
 */

const TOKEN_ID = /^[a-zA-Z0-9]{8,40}$/;
const TOKEN_EXP = /^\d{10,12}$/;
const TOKEN_SIG = /^[A-Za-z0-9_-]{20,128}$/;

/** Structural check only. It does not prove the signature is valid. */
export function isPetitionPdfTokenShape(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [id, exp, sig] = parts;
  return TOKEN_ID.test(id) && TOKEN_EXP.test(exp) && TOKEN_SIG.test(sig);
}

/** Same-origin path that opens the prefilled PDF. */
export function filledPetitionPdfUrl(token: string): string {
  return `/api/petition/pdf/filled?t=${encodeURIComponent(token)}`;
}

/**
 * True when `value` is our filled-PDF path and nothing else.
 * Rejects absolute URLs, protocol-relative URLs, and extra query keys.
 */
export function isSafeFilledPetitionPdfHref(value: string): boolean {
  if (!value.startsWith("/api/petition/pdf/filled?")) return false;
  if (value.includes("://") || value.includes("\\") || value.includes("//")) return false;
  let url: URL;
  try {
    url = new URL(value, "https://petition.local");
  } catch {
    return false;
  }
  if (url.origin !== "https://petition.local") return false;
  if (url.pathname !== "/api/petition/pdf/filled") return false;
  const keys = [...url.searchParams.keys()];
  if (keys.length !== 1 || keys[0] !== "t") return false;
  const token = url.searchParams.get("t") ?? "";
  return isPetitionPdfTokenShape(token);
}
