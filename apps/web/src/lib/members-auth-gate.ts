/**
 * Path rules for the members-only auth gate in middleware.
 * Keep this module free of Node/Edge-only APIs so tests can import it as-is.
 */

const TRAILING_SLASHES = /\/+$/;

function normalizePath(pathname: string): string {
  if (!pathname) return "/";
  const trimmed = pathname.replace(TRAILING_SLASHES, "");
  return trimmed === "" ? "/" : trimmed;
}

function pathIs(normalized: string, root: string): boolean {
  return normalized === root || normalized.startsWith(`${root}/`);
}

/** Pages that must not render until a session JWT is present. */
export function isMembersPagePath(pathname: string): boolean {
  const p = normalizePath(pathname);
  return pathIs(p, "/portal") || pathIs(p, "/setup") || pathIs(p, "/admin");
}

/** JSON APIs that must 401 before any handler runs, for signed-out callers. */
export function isMembersApiPath(pathname: string): boolean {
  const p = normalizePath(pathname);
  return pathIs(p, "/api/portal") || pathIs(p, "/api/push") || pathIs(p, "/api/admin");
}

export function isMembersOnlyPath(pathname: string): boolean {
  return isMembersPagePath(pathname) || isMembersApiPath(pathname);
}

/** Query keys Next.js adds for RSC / prefetch; never keep them in callbackUrl. */
const DROP_QUERY_KEYS = new Set(["_rsc"]);

export function loginCallbackUrl(pathname: string, searchParams?: URLSearchParams): string {
  const path = pathname || "/portal";
  if (!searchParams) return path;
  const kept = new URLSearchParams();
  for (const [key, value] of searchParams) {
    if (DROP_QUERY_KEYS.has(key)) continue;
    kept.append(key, value);
  }
  const query = kept.toString();
  return query ? `${path}?${query}` : path;
}

/** Sign-in path with callback; always starts with /login. */
export function loginRedirectPath(pathname: string, searchParams?: URLSearchParams): string {
  return `/login?callbackUrl=${encodeURIComponent(loginCallbackUrl(pathname, searchParams))}`;
}

function firstHeaderHop(value: string | null | undefined): string {
  if (!value) return "";
  return value.split(",")[0].trim();
}

function hostnameOf(hostOrUrl: string): string {
  const raw = hostOrUrl.trim();
  if (!raw) return "";
  try {
    const url = raw.includes("://") ? new URL(raw) : new URL(`http://${raw}`);
    return (url.hostname || "").toLowerCase();
  } catch {
    return "";
  }
}

/** Loopback / wildcard listen addresses that must not appear in a public Location. */
export function isInternalListenHost(hostOrUrl: string): boolean {
  const host = hostnameOf(hostOrUrl);
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0";
}

function originFromHost(proto: string, host: string): string | null {
  const protocol = proto === "http" || proto === "https" ? proto : "https";
  const cleaned = firstHeaderHop(host);
  if (!cleaned || isInternalListenHost(cleaned)) return null;
  try {
    return new URL(`${protocol}://${cleaned}`).origin;
  } catch {
    return null;
  }
}

/**
 * Public site origin for a login redirect.
 * Prefer NEXTAUTH_URL so a spoofed X-Forwarded-Host cannot open-redirect.
 * Otherwise use a non-internal X-Forwarded-Host or Host. Last resort is the
 * request origin (dev / direct listen).
 */
export function requestPublicOrigin(opts: {
  nextAuthUrl?: string | null;
  forwardedHost?: string | null;
  forwardedProto?: string | null;
  host?: string | null;
  requestOrigin?: string | null;
}): string {
  const configured = opts.nextAuthUrl?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      /* fall through */
    }
  }
  const forwarded = originFromHost(firstHeaderHop(opts.forwardedProto) || "https", opts.forwardedHost ?? "");
  if (forwarded) return forwarded;
  const fromHost = originFromHost(
    firstHeaderHop(opts.forwardedProto) ||
      (opts.requestOrigin && opts.requestOrigin.startsWith("http:") ? "http" : "https"),
    opts.host ?? "",
  );
  if (fromHost) return fromHost;
  if (opts.requestOrigin) {
    try {
      return new URL(opts.requestOrigin).origin;
    } catch {
      /* fall through */
    }
  }
  return "http://localhost";
}

/** Absolute login Location. Next.js middleware rejects relative Location values. */
export function loginRedirectLocation(
  pathname: string,
  searchParams: URLSearchParams | undefined,
  origin: string,
): string {
  const url = new URL(loginRedirectPath(pathname, searchParams), origin);
  return url.toString();
}

export function isSafeLoginLocation(location: string, expectedOrigin?: string): boolean {
  try {
    const url = new URL(location);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (url.pathname !== "/login") return false;
    if (expectedOrigin && url.origin !== expectedOrigin) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Strings that must never appear in a signed-out response body for a
 * members-only route. Includes known leak text from portal pages/layout.
 */
export const PROTECTED_CONTENT_MARKERS = [
  "Officer chairs with terms and handoff notes for succession",
  "handoff notes for succession",
  "Signed in as",
  "Edit this page in Website settings",
  "Members portal",
] as const;

export function findProtectedContent(body: string): string[] {
  if (!body) return [];
  return PROTECTED_CONTENT_MARKERS.filter((marker) => body.includes(marker));
}
