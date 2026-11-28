/** Public base URL for this LodgeWare instance (no trailing slash). */
export function siteBaseUrl(): string {
  const raw =
    process.env.NEXTAUTH_URL?.trim() ||
    process.env.SITE_URL?.trim() ||
    process.env.AUTH_URL?.trim() ||
    "";
  const cleaned = raw.replace(/\/$/, "");
  return cleaned || "http://127.0.0.1";
}
