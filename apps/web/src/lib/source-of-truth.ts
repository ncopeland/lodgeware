/**
 * Dual-mode source of truth for LodgeWare.
 *
 * Grand View ON: optional sync for configured scopes (local rows = cache + externalId).
 * Grand View OFF: full local CRUD for everything.
 *
 * ALWAYS LodgeWare SoT (never ceded to GV), with or without integration:
 * - dues (charges, payments) — lodge collects from members
 * - GL remittance ledger — lodge tracks what it remits to Grand Lodge
 * - candidate/degree pipeline — lodge runs petitions & degrees, reports to GL as required
 * - group chat — lodge member messaging
 * - trestleboard, minutes archive UX, succession handoff notes, gallery/brochure, dinner RSVPs
 *
 * OPTIONAL GV sync (when listed in scopes):
 * - lodge_settings, officers, roster, meetings
 * - tasks — "Tasks Created by Lodge" (pull/push with GV Tasks)
 * - petitions — push-only web Form → GV prospect / Petitioned (pipeline stays local SoT)
 */

export type SyncScope =
  | "lodge_settings"
  | "officers"
  | "roster"
  | "meetings"
  | "tasks"
  /** Push-only: web petitions → GV prospect / Petitioned event (pipeline stays LodgeWare SoT). */
  | "petitions";

export type GrandViewConfig = {
  enabled: boolean;
  host?: string;
  ouId?: string;
  /** Only these scopes treat GV as SoT when enabled. Never includes dues|pipeline|chat.
   *  `petitions` is push-only (not SoT). */
  scopes: SyncScope[];
  allowLocalHandoffNotes: boolean;
  allowLocalOnlyEvents: boolean;
  notes?: string;
};

export type IntegrationsConfig = {
  grandview: GrandViewConfig;
};

export const DEFAULT_GRANDVIEW: GrandViewConfig = {
  enabled: false,
  scopes: ["lodge_settings", "officers", "roster", "tasks"],
  allowLocalHandoffNotes: true,
  allowLocalOnlyEvents: true,
};

export function isGrandViewEnabled(integrations?: IntegrationsConfig | null) {
  return Boolean(integrations?.grandview?.enabled);
}

export function scopeIsGvSot(
  integrations: IntegrationsConfig | null | undefined,
  scope: SyncScope
) {
  const gv = integrations?.grandview;
  if (!gv?.enabled) return false;
  return gv.scopes.includes(scope);
}

export function canLocallyEdit(
  integrations: IntegrationsConfig | null | undefined,
  scope: SyncScope
) {
  return !scopeIsGvSot(integrations, scope);
}

/** Domains that are always mutable in LodgeWare. */
export function isAlwaysLocalDomain(
  _domain: "dues" | "pipeline" | "trestleboard" | "minutes" | "chat"
) {
  return true;
}
