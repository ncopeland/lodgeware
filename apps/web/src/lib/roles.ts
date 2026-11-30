/**
 * Portal login roles.
 *
 * The stored role is one code (PM, MM, EA, FC, WM, SW, JW, SD, JD, SS, JS,
 * SEC, TREAS, CHAP, WEBM) plus the legacy values member, officer, and admin.
 * Lodge affiliation is a separate field on the user. Do not store a compound
 * such as a lodge short name glued to a degree.
 *
 * Lowercase chair aliases and secretary/treasurer still resolve so existing
 * rows and SSO maps keep working. member is not MM. officer is not PM.
 */

export const PORTAL_ROLE_CODES = [
  "PM",
  "MM",
  "EA",
  "FC",
  "WM",
  "SW",
  "JW",
  "SD",
  "JD",
  "SS",
  "JS",
  "SEC",
  "TREAS",
  "CHAP",
  "WEBM",
] as const;

export type PortalRoleCode = (typeof PORTAL_ROLE_CODES)[number];

export const LEGACY_ROLES = ["member", "officer", "admin"] as const;

export type LegacyRole = (typeof LEGACY_ROLES)[number];

export type LodgeRole = PortalRoleCode | LegacyRole;

export const ROLE_LABELS: Record<LodgeRole, string> = {
  PM: "Past Master",
  MM: "Master Mason",
  EA: "Entered Apprentice",
  FC: "Fellow Craft",
  WM: "Worshipful Master",
  SW: "Senior Warden",
  JW: "Junior Warden",
  SD: "Senior Deacon",
  JD: "Junior Deacon",
  SS: "Senior Steward",
  JS: "Junior Steward",
  SEC: "Secretary",
  TREAS: "Treasurer",
  CHAP: "Chaplain",
  WEBM: "Webmaster",
  member: "Member",
  officer: "Officer",
  admin: "Admin",
};

/** Offices that can be assigned a lodge task. Degrees are not offices. */
export const TASK_ASSIGNEE_ROLES = [
  "WM",
  "SW",
  "JW",
  "SD",
  "JD",
  "SS",
  "JS",
  "SEC",
  "TREAS",
  "CHAP",
  "PM",
  "WEBM",
] as const;

/**
 * Officer-seat codes that already exist. Extra seats (SS, JS, Chaplain, …)
 * can be added in the officers UI; they do not get a portal role from this map.
 */
export const OFFICE_SEAT_ROLE: Record<string, LodgeRole> = {
  WM: "WM",
  SW: "SW",
  JW: "JW",
  T: "TREAS",
  S: "SEC",
  SD: "SD",
  JD: "JD",
};

/** Full labels and legacy chair names that are not themselves portal codes. */
const ROLE_ALIASES: Record<string, LodgeRole> = {
  secretary: "SEC",
  treasurer: "TREAS",
  "past master": "PM",
  "master mason": "MM",
  "entered apprentice": "EA",
  "fellow craft": "FC",
  "worshipful master": "WM",
  "senior warden": "SW",
  "junior warden": "JW",
  "senior deacon": "SD",
  "junior deacon": "JD",
  "senior steward": "SS",
  "junior steward": "JS",
  chaplain: "CHAP",
  webmaster: "WEBM",
};

const PORTAL_ROLE_SET = new Set<string>(PORTAL_ROLE_CODES);

export const VISITOR_LODGE = "Visitor";

export function normalizeRole(role?: string | null): LodgeRole | null {
  if (role == null) return null;
  const trimmed = role.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === "member" || lower === "officer" || lower === "admin") {
    return lower;
  }
  const upper = trimmed.toUpperCase();
  if (PORTAL_ROLE_SET.has(upper)) return upper as PortalRoleCode;
  return ROLE_ALIASES[lower] ?? null;
}

export function roleLabel(role?: string | null): string {
  const code = normalizeRole(role);
  if (!code) return role?.trim() || "Member";
  return ROLE_LABELS[code];
}

export function roleForOfficeCode(office: string): LodgeRole | null {
  return OFFICE_SEAT_ROLE[office] ?? null;
}

/**
 * Role to store when a roster login is refreshed from officer seats.
 * A current chair wins. No chair does not demote an existing login
 * (including PM, admin, officer, member, or a legacy chair code) to member,
 * and it does not rewrite member into MM.
 */
export function nextRosterRole(
  existingRole: string | null | undefined,
  seatRole: string,
): string {
  const seat = normalizeRole(seatRole) ?? "member";
  if (seat !== "member") return seat;
  const existing = existingRole?.trim();
  if (existing) return existing;
  return "member";
}

export function normalizeLodgeName(value?: string | null): string | null {
  if (value == null) return null;
  const collapsed = value.replace(/[\r\n\t]+/g, " ").replace(/ {2,}/g, " ").trim();
  if (!collapsed) return null;
  if (collapsed.length > 40) {
    throw new Error("Lodge name must be 40 characters or fewer.");
  }
  return collapsed;
}

/** Role and lodge are stored as two fields. Unknown compounds are rejected. */
export function identityToStore(input: {
  role?: string | null;
  lodgeName?: string | null;
}): { role: LodgeRole; lodgeName: string | null } {
  const role = normalizeRole(input.role);
  if (!role) {
    throw new Error("Role is not a recognized login.");
  }
  return { role, lodgeName: normalizeLodgeName(input.lodgeName) };
}

export function formatPortalIdentity(
  role?: string | null,
  lodgeName?: string | null,
): string {
  const label = roleLabel(role);
  let lodge: string | null = null;
  try {
    lodge = normalizeLodgeName(lodgeName);
  } catch {
    lodge = lodgeName?.trim() || null;
  }
  return lodge ? `${label} · ${lodge}` : label;
}

/** This lodge's short name (when the tenant has one) and Visitor. */
export function suggestedLodgeNames(ownShortName?: string | null): string[] {
  const out: string[] = [];
  const own = ownShortName?.trim();
  if (own) out.push(own);
  if (!out.some((name) => name.toLowerCase() === VISITOR_LODGE.toLowerCase())) {
    out.push(VISITOR_LODGE);
  }
  return out;
}

export function roleSelectValue(current?: string | null): string {
  if (!current?.trim()) return "member";
  return normalizeRole(current) ?? current.trim();
}

/** New codes first, then admin. Legacy values stay only when that row still has one. */
export function roleSelectOptions(
  current?: string | null,
): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = PORTAL_ROLE_CODES.map((code) => ({
    value: code,
    label: `${code} — ${ROLE_LABELS[code]}`,
  }));
  options.push({ value: "admin", label: "admin — Admin" });
  const selected = roleSelectValue(current);
  if (!options.some((option) => option.value === selected)) {
    options.push({
      value: selected,
      label: `${roleLabel(selected)} (current)`,
    });
  }
  return options;
}

export function hasAdminPowers(role?: string | null): boolean {
  const code = normalizeRole(role);
  return code === "admin" || code === "WEBM";
}

/** Worshipful Master, admin, or webmaster. Secretary is not included. */
export function canModerateAsWmOrAdmin(role?: string | null): boolean {
  return hasAdminPowers(role) || normalizeRole(role) === "WM";
}

/**
 * A roster editor who is not an admin may change lodge and ordinary roles.
 * They may keep an existing admin or webmaster login unchanged, but they
 * cannot grant or swap those two logins.
 */
export function identityChangeAllowed(opts: {
  editorRole?: string | null;
  existingRole?: string | null;
  nextRole: string;
}): boolean {
  const next = normalizeRole(opts.nextRole);
  if (!next) return false;
  if (hasAdminPowers(opts.editorRole)) return true;
  const existing = normalizeRole(opts.existingRole);
  if (existing && existing === next) return true;
  if (hasAdminPowers(next)) return false;
  if (existing && hasAdminPowers(existing)) return false;
  return true;
}

export function roleOptionsForEditor(
  editorRole: string | null | undefined,
  current?: string | null,
): { value: string; label: string }[] {
  const currentCode = normalizeRole(current);
  return roleSelectOptions(current).filter((option) => {
    if (hasAdminPowers(editorRole)) return true;
    if (!hasAdminPowers(option.value)) return true;
    return currentCode !== null && currentCode === normalizeRole(option.value);
  });
}

function groupHit(groups: string[], map: Record<string, string>, key: string): boolean {
  const name = map[key];
  return Boolean(name) && groups.includes(name);
}

/**
 * Map IdP groups to a portal role.
 *
 * `map` keys are optional. Legacy keys (member, officer, admin, wm, sw, jw,
 * treasurer, secretary, sd, jd) still work when the new keys are absent.
 * Optional keys use the portal codes (PM, MM, EA, FC, WM, SW, JW, SD, JD,
 * SS, JS, SEC, TREAS, CHAP, WEBM). A matching legacy chair group is stored
 * as the new code (wm → WM, secretary → SEC). member stays member.
 * officer stays officer. admin stays admin.
 */
export function resolveRoleFromGroups(
  groups: string[],
  map: Record<string, string>,
): LodgeRole {
  if (groupHit(groups, map, "admin") || groups.includes("authentik Admins")) {
    return "admin";
  }
  if (groupHit(groups, map, "WEBM") || groupHit(groups, map, "webm")) {
    return "WEBM";
  }

  const chairs: { keys: string[]; role: PortalRoleCode }[] = [
    { keys: ["WM", "wm"], role: "WM" },
    { keys: ["SW", "sw"], role: "SW" },
    { keys: ["JW", "jw"], role: "JW" },
    { keys: ["TREAS", "treasurer"], role: "TREAS" },
    { keys: ["SEC", "secretary"], role: "SEC" },
    { keys: ["SD", "sd"], role: "SD" },
    { keys: ["JD", "jd"], role: "JD" },
  ];
  for (const chair of chairs) {
    if (chair.keys.some((key) => groupHit(groups, map, key))) return chair.role;
  }

  const ordinary: { keys: string[]; role: LodgeRole }[] = [
    { keys: ["PM", "pm"], role: "PM" },
    { keys: ["SS", "ss"], role: "SS" },
    { keys: ["JS", "js"], role: "JS" },
    { keys: ["CHAP", "chap"], role: "CHAP" },
    { keys: ["officer"], role: "officer" },
  ];
  for (const row of ordinary) {
    if (row.keys.some((key) => groupHit(groups, map, key))) return row.role;
  }

  const degrees: { keys: string[]; role: LodgeRole }[] = [
    { keys: ["MM", "mm"], role: "MM" },
    { keys: ["EA", "ea"], role: "EA" },
    { keys: ["FC", "fc"], role: "FC" },
    { keys: ["member"], role: "member" },
  ];
  for (const row of degrees) {
    if (row.keys.some((key) => groupHit(groups, map, key))) return row.role;
  }

  return "member";
}

function isDegreeOrMember(role?: string | null): boolean {
  const code = normalizeRole(role);
  return code === "member" || code === "MM" || code === "EA" || code === "FC";
}

export function isOfficer(role?: string | null): boolean {
  const code = normalizeRole(role);
  if (!code || isDegreeOrMember(role)) return false;
  return (
    hasAdminPowers(role) ||
    code === "officer" ||
    code === "PM" ||
    code === "SS" ||
    code === "JS" ||
    code === "CHAP" ||
    code === "WM" ||
    code === "SW" ||
    code === "JW" ||
    code === "SD" ||
    code === "JD" ||
    code === "SEC" ||
    code === "TREAS"
  );
}

export function canPostAnnouncements(role?: string | null) {
  return isOfficer(role);
}

export function canManageCalendar(role?: string | null) {
  return isOfficer(role);
}

export function canWriteMinutes(role?: string | null) {
  const code = normalizeRole(role);
  return code === "SEC" || code === "WM" || hasAdminPowers(role);
}

export function canManageDocuments(role?: string | null) {
  const code = normalizeRole(role);
  return code === "SEC" || code === "WM" || hasAdminPowers(role);
}

/** Website settings (tenant.json + Lodge row): WM, Secretary, admin, webmaster. */
export function canManageSiteSettings(role?: string | null) {
  const code = normalizeRole(role);
  return code === "SEC" || code === "WM" || hasAdminPowers(role);
}

export function canManageOfficers(role?: string | null) {
  const code = normalizeRole(role);
  return code === "WM" || code === "SW" || code === "SEC" || hasAdminPowers(role);
}

export function canManageRoster(role?: string | null) {
  const code = normalizeRole(role);
  return code === "SEC" || code === "WM" || hasAdminPowers(role);
}

export function canManageDues(role?: string | null) {
  const code = normalizeRole(role);
  return code === "TREAS" || code === "SEC" || code === "WM" || hasAdminPowers(role);
}

export function canManagePipeline(role?: string | null) {
  const code = normalizeRole(role);
  return (
    code === "SEC" ||
    code === "WM" ||
    code === "SW" ||
    hasAdminPowers(role) ||
    code === "officer" ||
    code === "PM" ||
    code === "SS" ||
    code === "JS" ||
    code === "CHAP"
  );
}

export function canManageTasks(role?: string | null) {
  return isOfficer(role);
}

export function canPostChat(role?: string | null) {
  return Boolean(role);
}

export function canAccessOfficerChat(role?: string | null) {
  return isOfficer(role);
}

/** Officers and admins may edit this lodge's public website content. */
export function canEditPublicSite(role?: string | null) {
  return isOfficer(role);
}

/** Stored role strings that can open officer tools, including legacy aliases. */
export const OFFICER_LOOKUP_ROLES = [
  "PM",
  "SS",
  "JS",
  "CHAP",
  "WEBM",
  "WM",
  "SW",
  "JW",
  "SD",
  "JD",
  "SEC",
  "TREAS",
  "officer",
  "admin",
  "pm",
  "ss",
  "js",
  "chap",
  "webm",
  "wm",
  "sw",
  "jw",
  "sd",
  "jd",
  "secretary",
  "treasurer",
] as const;
