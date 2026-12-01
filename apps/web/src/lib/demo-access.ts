/**
 * Path rules for the Demo Secretary. Safe to import from client components
 * and middleware: no database, no cookies, no gate.
 */

export const DEMO_SECRETARY_EMAIL = "demo-secretary@lodgeware.invalid";

const HIDDEN_PREFIXES = [
  "/portal/roster",
  "/portal/dues",
  "/portal/minutes",
  "/portal/pipeline",
  "/portal/chat",
  "/portal/officers",
  "/portal/ledger",
  "/portal/correspondence",
  "/portal/mail",
  "/portal/past-masters",
  "/api/portal/roster",
  "/api/portal/dues",
  "/api/portal/minutes",
  "/api/portal/pipeline",
  "/api/portal/chat",
  "/api/portal/officers",
  "/api/portal/export",
  "/api/portal/ledger",
  "/api/portal/mail",
  "/api/portal/correspondence",
  "/api/portal/past-masters",
];

function normalizePath(pathname: string): string {
  if (!pathname) return "/";
  const trimmed = pathname.split("?")[0].split("#")[0].replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

export function isDemoSecretaryEmail(email: string | null | undefined): boolean {
  return (email ?? "").trim().toLowerCase() === DEMO_SECRETARY_EMAIL;
}

export function demoHidesPath(pathname: string): boolean {
  const path = normalizePath(pathname);
  return HIDDEN_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/** Other accounts are unchanged. The Demo Secretary cannot open the hidden paths. */
export function demoSessionMayOpen(email: string | null | undefined, pathname: string): boolean {
  if (!isDemoSecretaryEmail(email)) return true;
  return !demoHidesPath(pathname);
}
