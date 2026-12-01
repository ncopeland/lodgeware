export type LodgeRole =
  | "member"
  | "officer"
  | "admin"
  | "wm"
  | "sw"
  | "jw"
  | "treasurer"
  | "secretary"
  | "sd"
  | "jd";

const OFFICE_KEYS = [
  "wm",
  "sw",
  "jw",
  "treasurer",
  "secretary",
  "sd",
  "jd",
] as const;

export function resolveRoleFromGroups(
  groups: string[],
  map: Record<string, string>
): LodgeRole {
  if (groups.includes(map.admin) || groups.includes("authentik Admins")) {
    return "admin";
  }
  for (const key of OFFICE_KEYS) {
    if (map[key] && groups.includes(map[key])) return key;
  }
  if (groups.includes(map.officer)) return "officer";
  if (groups.includes(map.member)) return "member";
  // Allow any authenticated SSO user into the portal as member
  return "member";
}

export function isOfficer(role?: string | null) {
  if (!role) return false;
  return (
    role === "officer" ||
    role === "admin" ||
    OFFICE_KEYS.includes(role as (typeof OFFICE_KEYS)[number])
  );
}

export function canPostAnnouncements(role?: string | null) {
  return isOfficer(role);
}

export function canManageCalendar(role?: string | null) {
  return isOfficer(role);
}

export function canWriteMinutes(role?: string | null) {
  return role === "secretary" || role === "wm" || role === "admin";
}

export function canManageDocuments(role?: string | null) {
  return role === "secretary" || role === "wm" || role === "admin";
}

/** Website settings (tenant.json + Lodge row): WM, Secretary, admin. */
export function canManageSiteSettings(role?: string | null) {
  return role === "secretary" || role === "wm" || role === "admin";
}

/**
 * On-page Web editor: the settings roles, or any account with the separate
 * canEditSite grant. The grant does not change the role.
 */
export function canEditWebSite(role?: string | null, canEditSite?: boolean | null) {
  return canManageSiteSettings(role) || canEditSite === true;
}

/** Who may turn Web editor on or off. Role codes are not changed by this. */
export function canGrantWebEditor(role?: string | null) {
  return canManageSiteSettings(role);
}

export function canManageOfficers(role?: string | null) {
  return role === "wm" || role === "sw" || role === "secretary" || role === "admin";
}

export function canManageRoster(role?: string | null) {
  return role === "secretary" || role === "wm" || role === "admin";
}

export function canManageDues(role?: string | null) {
  return (
    role === "treasurer" ||
    role === "secretary" ||
    role === "wm" ||
    role === "admin"
  );
}

export function canManagePipeline(role?: string | null) {
  return (
    role === "secretary" ||
    role === "wm" ||
    role === "sw" ||
    role === "admin" ||
    role === "officer"
  );
}

export function canManageTasks(role?: string | null) {
  return isOfficer(role);
}

export function canPostChat(role?: string | null) {
  return Boolean(role); // any authenticated portal user
}

export function canAccessOfficerChat(role?: string | null) {
  return isOfficer(role);
}

/** Officers and admins may edit this lodge's public website content. */
export function canEditPublicSite(role?: string | null) {
  return isOfficer(role);
}
