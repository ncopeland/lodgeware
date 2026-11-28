"use server";

import { writeFileSync, renameSync } from "fs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireOfficer } from "@/lib/officer-auth";
import { canManageSiteSettings } from "@/lib/roles";
import {
  clearTenantCache,
  getLodge,
  loadTenantFile,
  tenantConfigPath,
  type TenantConfig,
} from "@/lib/tenant";
import {
  findJurisdiction,
  familyFromAffiliation,
  normalizeState,
  usualStyleForState,
  type AffiliationChoice,
} from "@/lib/jurisdiction";

const AFFILIATIONS = new Set<AffiliationChoice>(["af_am", "f_am", "pha", "other"]);

function revalidateAll() {
  for (const p of [
    "/",
    "/visit",
    "/join",
    "/history",
    "/calendar",
    "/gallery",
    "/what-is-masonry",
    "/install",
    "/setup",
    "/portal",
    "/portal/site",
    "/manifest.webmanifest",
  ]) {
    revalidatePath(p);
  }
}

function styleFor(
  affiliation: AffiliationChoice,
  otherStyle: string,
  phaStyle: string,
  state: string | null,
): string {
  if (affiliation === "af_am") return "A.F. & A.M.";
  if (affiliation === "f_am") return "F. & A.M.";
  if (affiliation === "pha") {
    if (phaStyle === "faam") return "F. & A.A.M.";
    if (phaStyle === "other") return otherStyle.trim() || "F. & A.M.";
    return "F. & A.M.";
  }
  return otherStyle.trim() || usualStyleForState(state) || "";
}

export async function saveAffiliationSettings(formData: FormData) {
  const officer = await requireOfficer();
  if (!canManageSiteSettings(officer.role)) {
    throw new Error("Only the Worshipful Master, Secretary, or an admin can change lodge style.");
  }
  const nextState = normalizeState(String(formData.get("state") || ""));
  const affiliationRaw = String(formData.get("affiliation") || "").trim();
  if (!AFFILIATIONS.has(affiliationRaw as AffiliationChoice)) {
    throw new Error("Choose a lodge style / affiliation.");
  }
  const affiliation = affiliationRaw as AffiliationChoice;
  const otherStyle = String(formData.get("otherStyle") || "");
  const phaStyle = String(formData.get("phaStyle") || "fam");
  const style = styleFor(affiliation, otherStyle, phaStyle, nextState);

  const tenant = loadTenantFile();
  const updated: TenantConfig = {
    ...tenant,
    affiliation,
    style: style || tenant.style,
  };
  if (nextState) updated.state = nextState;

  const family = familyFromAffiliation(affiliation);
  const entry =
    nextState && family ? findJurisdiction(nextState, family) : null;
  if (entry && updated.jurisdictionAuto !== false) {
    updated.jurisdiction = entry.name;
  }

  const dest = tenantConfigPath();
  const tmp = dest + ".tmp";
  writeFileSync(tmp, JSON.stringify(updated, null, 2) + "\n", { mode: 0o644 });
  renameSync(tmp, dest);
  clearTenantCache();

  const lodge = await getLodge();
  if (entry && updated.jurisdictionAuto !== false) {
    await prisma.lodge.update({
      where: { id: lodge.id },
      data: {
        jurisdiction: entry.name,
        ...(nextState ? { state: nextState } : {}),
      },
    });
  } else if (nextState && nextState !== lodge.state) {
    await prisma.lodge.update({
      where: { id: lodge.id },
      data: { state: nextState },
    });
  }

  revalidateAll();
  const destPath = String(formData.get("returnTo") || "/setup");
  redirect(destPath.startsWith("/") ? destPath : "/setup");
}
