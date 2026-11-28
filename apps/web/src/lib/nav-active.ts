/** Normalize a pathname or href for public-nav current-page matching. */
export function normalizeNavPath(value: string): string {
  const raw = (value || "/").split("?")[0].split("#")[0].trim();
  if (!raw) return "/";
  const withSlash = raw.startsWith("/") ? raw : `/${raw}`;
  if (withSlash.length > 1 && withSlash.endsWith("/")) {
    return withSlash.replace(/\/+$/, "") || "/";
  }
  return withSlash;
}

/**
 * True when a public site nav href should show as the current page.
 * Home (`/`) matches only the exact home path. Other items also match
 * nested paths (e.g. `/calendar` matches `/calendar/events`).
 */
export function navItemIsActive(href: string, pathname: string): boolean {
  const path = normalizeNavPath(pathname);
  const target = normalizeNavPath(href);
  if (target === "/") return path === "/";
  return path === target || path.startsWith(`${target}/`);
}
