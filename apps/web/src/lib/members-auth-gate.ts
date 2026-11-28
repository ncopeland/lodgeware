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


/** Relative sign-in path. Always relative so Location never exposes the internal listen host. */
export function loginRedirectLocation(pathname: string, searchParams?: URLSearchParams): string {
  return `/login?callbackUrl=${encodeURIComponent(loginCallbackUrl(pathname, searchParams))}`;
}

/** True when Location is a same-origin sign-in path, not an absolute internal URL. */
export function isRelativeLoginLocation(location: string): boolean {
  return location.startsWith("/login?") || location === "/login";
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
