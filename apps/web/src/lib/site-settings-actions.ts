"use server";

import { copyFileSync, existsSync, renameSync, writeFileSync } from "fs";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireOfficer, type OfficerContext } from "@/lib/officer-auth";
import { canManageSiteSettings } from "@/lib/roles";
import { logContentChange } from "@/lib/content-log";
import {
  clearTenantCache,
  getLodge,
  getPetitionConfig,
  loadTenantFile,
  tenantConfigPath,
  type TenantConfig,
} from "@/lib/tenant";
import {
  SettingsError,
  applySettings,
  isSettingsSection,
  type LodgeSettingsRow,
  type SettingsSectionId,
} from "@/lib/site-settings";
import { GALLERY_MAX_BYTES, detectImageExt, uploadRoot } from "@/lib/public-content";
import { SITE_BUILDER_PATH, builderReturnBase } from "@/lib/site-builder";

async function requireSettingsEditor(): Promise<OfficerContext> {
  const ctx = await requireOfficer();
  if (!canManageSiteSettings(ctx.role)) {
    throw new SettingsError("Only the Worshipful Master, Secretary, or an admin can change website settings.");
  }
  return ctx;
}

/**
 * Write tenant.json atomically (temp file + rename) and keep the previous
 * copy as tenant.json.prev so a bad save can be rolled back by hand.
 */
function writeTenantAtomic(next: TenantConfig) {
  const dest = tenantConfigPath();
  const tmp = `${dest}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { mode: 0o644 });
  if (existsSync(dest)) copyFileSync(dest, `${dest}.prev`);
  renameSync(tmp, dest);
}

function revalidateEverything() {
  revalidatePath("/", "layout");
  revalidatePath("/manifest.webmanifest");
  revalidatePath(SITE_BUILDER_PATH);
}

function flashTarget(section: string, ok: boolean, msg: string | undefined, returnTo: unknown) {
  const base = builderReturnBase(returnTo);
  if (base === SITE_BUILDER_PATH) {
    const q = ok
      ? `saved=${encodeURIComponent(section)}&page=home`
      : `error=${encodeURIComponent((msg || "Could not save.").slice(0, 240))}&section=${encodeURIComponent(section)}&page=home`;
    return `${base}?${q}`;
  }
  const q = ok
    ? `saved=${encodeURIComponent(section)}`
    : `error=${encodeURIComponent((msg || "Could not save.").slice(0, 240))}&section=${encodeURIComponent(section)}`;
  return `/portal/site?${q}#${section}`;
}

function flashUrl(section: string, ok: boolean, msg?: string) {
  return flashTarget(section, ok, msg, null);
}

function effectivePetition() {
  const p = getPetitionConfig();
  return {
    petitionEnabled: p.enabled !== false,
    onlineEnabled: p.onlineEnabled !== false,
    pdfEnabled: Boolean(p.pdfEnabled),
  };
}

async function applyAndPersist(
  ctx: OfficerContext,
  section: SettingsSectionId,
  form: { get(name: string): unknown },
) {
  clearTenantCache();
  const tenant = loadTenantFile();
  const lodge = await getLodge();
  const eff = effectivePetition();
  const update = applySettings(section, tenant, lodge as unknown as LodgeSettingsRow, form, eff);
  if (update.changed.length === 0) return update;

  const tenantChanged = JSON.stringify(update.tenant) !== JSON.stringify(tenant);
  if (tenantChanged) writeTenantAtomic(update.tenant);
  try {
    if (Object.keys(update.lodge).length > 0) {
      await prisma.lodge.update({ where: { id: lodge.id }, data: update.lodge });
    }
  } catch (e) {
    // Keep tenant.json and the DB in step: put the old file back.
    if (tenantChanged) writeTenantAtomic(tenant);
    throw e;
  } finally {
    clearTenantCache();
  }
  await logContentChange({
    ctx,
    action: "update_settings",
    targetType: "settings",
    targetId: section,
    summary: `Website settings (${section}): ${update.changed.slice(0, 12).join(", ")}`,
    after: { changed: update.changed },
  });
  revalidateEverything();
  return update;
}

/** Replace the optional home archive feature. An empty image removes it. */
export async function commitArchiveFeature(
  ctx: OfficerContext,
  feature: { title: string; body: string; image: string; fullImage: string; alt: string; caption: string } | null,
  summary: string,
) {
  clearTenantCache();
  const tenant = loadTenantFile();
  const next = JSON.parse(JSON.stringify(tenant)) as TenantConfig;
  next.publicCopy = { ...(next.publicCopy ?? {}) };
  if (!feature?.image) delete next.publicCopy.archiveFeature;
  else next.publicCopy.archiveFeature = feature;
  writeTenantAtomic(next);
  clearTenantCache();
  await logContentChange({
    ctx,
    action: "update_settings",
    targetType: "settings",
    targetId: "archive",
    summary,
    before: { archiveFeature: tenant.publicCopy?.archiveFeature ?? null },
    after: { archiveFeature: feature },
  });
  revalidateEverything();
}

/** Patch a few publicCopy keys without rewriting the rest of the tenant. */
export async function commitPublicCopyPatch(
  ctx: OfficerContext,
  patch: Record<string, string>,
  summary: string,
) {
  clearTenantCache();
  const tenant = loadTenantFile();
  const next = JSON.parse(JSON.stringify(tenant)) as TenantConfig;
  next.publicCopy = { ...(next.publicCopy ?? {}) };
  const copy = next.publicCopy as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    const cleaned = value.replace(/\0/g, "").trim();
    if (!cleaned) delete copy[key];
    else copy[key] = cleaned;
  }
  writeTenantAtomic(next);
  clearTenantCache();
  await logContentChange({
    ctx,
    action: "update_settings",
    targetType: "settings",
    targetId: "publicCopy",
    summary,
    after: patch,
  });
  revalidateEverything();
  revalidatePath("/gallery");
}

/** Apply one settings section. Callers must already have checked the officer's role. */
export async function commitSettingsSection(
  ctx: OfficerContext,
  section: SettingsSectionId,
  form: { get(name: string): unknown },
) {
  return applyAndPersist(ctx, section, form);
}

/** One action for every settings section (hidden field "section"). */
export async function saveSiteSettings(formData: FormData) {
  const section = String(formData.get("section") || "");
  const returnTo = formData.get("returnTo");
  let target = flashTarget(section, true, undefined, returnTo);
  try {
    if (!isSettingsSection(section)) throw new SettingsError("Unknown settings section.");
    const ctx = await requireSettingsEditor();
    await applyAndPersist(ctx, section, formData);
  } catch (e) {
    const msg = e instanceof SettingsError ? e.message : "Could not save. Nothing was changed.";
    if (!(e instanceof SettingsError)) console.error("saveSiteSettings failed", e);
    target = flashTarget(section, false, msg, returnTo);
  }
  redirect(target);
}

/** Upload a new home-page picture and make it the main picture. */
export async function uploadHeroImage(formData: FormData) {
  let target = flashUrl("home", true);
  try {
    const ctx = await requireSettingsEditor();
    const file = formData.get("file") as File | null;
    if (!file || file.size <= 0) throw new SettingsError("Choose an image to upload.");
    if (file.size > GALLERY_MAX_BYTES) throw new SettingsError("Image too large (8 MB max).");
    const buf = Buffer.from(await file.arrayBuffer());
    const ext = detectImageExt(buf);
    if (!ext) throw new SettingsError("Only JPEG, PNG, WebP, or GIF images are allowed.");
    const lodge = await getLodge();
    const name = `hero-${Date.now()}-${randomBytes(3).toString("hex")}${ext}`;
    const dir = path.join(uploadRoot(), lodge.slug, "site");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, name), buf);
    const fields = new Map<string, string>([["heroImage", `/api/media/site/${name}`]]);
    // Keep the other Home page values exactly as stored.
    clearTenantCache();
    const copy = loadTenantFile().publicCopy ?? {};
    for (const k of ["heroImageAlt", "heroImageCaption", "heroBadge", "heroLead", "heroOfficersTitle", "sinceTitle", "sinceBody"] as const) {
      fields.set(k, String(copy[k] ?? ""));
    }
    const alt = String(formData.get("heroImageAlt") || "").trim();
    if (alt) fields.set("heroImageAlt", alt);
    await applyAndPersist(ctx, "home", { get: (n: string) => (fields.has(n) ? fields.get(n)! : null) });
  } catch (e) {
    const msg = e instanceof SettingsError ? e.message : "Upload failed. Nothing was changed.";
    if (!(e instanceof SettingsError)) console.error("uploadHeroImage failed", e);
    target = flashUrl("home", false, msg);
  }
  redirect(target);
}
