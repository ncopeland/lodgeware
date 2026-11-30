/**
 * LodgeWare portable lodge archive — formatVersion 1.
 *
 * Archive layout (tar.gz):
 *   manifest.json
 *   tenant.json
 *   data.json
 *   media/<path>
 *
 * IDs in the archive are the source IDs. Import remaps them.
 * Secrets never belong in the archive: password hashes stay out unless
 * includeAuth; Stripe and xAI keys are never written.
 */
import { createId } from "@/lib/portable-id";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { existsSync, mkdirSync, cpSync, readFileSync, writeFileSync } from "fs";
import { mkdtemp, rm } from "fs/promises";
import path from "path";
import { tmpdir } from "os";
import { spawnSync } from "child_process";
import { loadTenantFile, tenantConfigPath, getTenantSlug } from "@/lib/tenant";

export const FORMAT_NAME = "lodgeware-lodge-export";
export const FORMAT_VERSION = 1;

const ALWAYS_EXCLUDE = new Set(["PasswordResetToken"]);
/** Operational sync cache — not needed to stand the lodge back up. */
const OPTIONAL_EXCLUDE = new Set(["SyncRun"]);

const SECRET_USER_FIELDS = ["passwordHash", "authentikSub"] as const;
const NEVER_SECRET_KEY = /^(sk_live|sk_test|rk_live|rk_test|whsec_|xai-|xai_)/i;
const NEVER_SECRET_NAME =
  /^(.*_SECRET|.*_SECRET_KEY|.*STRIPE.*KEY|.*WEBHOOK.*SECRET|XAI_API_KEY|AI_API_KEY|SMTP_PASS|SMTP_PASSWORD|VAPID_PRIVATE_KEY|GRANDVIEW_API_KEY|NEXTAUTH_SECRET|ADMIN_PASSWORD|OIDC_CLIENT_SECRET|TURNSTILE_SECRET|ZAMMAD_API_TOKEN|ZAMMAD_TOKEN|ZAMMAD_HTTP_TOKEN)$/i;

const PATH_FIELDS = ["filePath", "imagePath"] as const;

const NO_REMAP_ID_FIELDS = new Set([
  "externalId",
  "grandviewExternalId",
  "grandviewOuId",
  "gvExternalId",
  "authentikSub",
  "feeProviderRef",
]);

function shouldRemapField(name: string): boolean {
  if (NO_REMAP_ID_FIELDS.has(name)) return false;
  return name === "id" || name === "lodgeId" || name.endsWith("Id");
}


export type ExportOptions = {
  lodgeIdOrSlug: string;
  outFile: string;
  includeAuth?: boolean;
  siteOrigin?: string;
};

export type ImportOptions = {
  archiveFile: string;
  slug: string;
  includeAuth?: boolean;
  siteOrigin?: string;
  dataDir?: string;
};

type DmmfModel = (typeof Prisma.dmmf.datamodel.models)[number];

function delegateName(modelName: string): string {
  return modelName.charAt(0).toLowerCase() + modelName.slice(1);
}

function scalarFields(model: DmmfModel) {
  return model.fields.filter((f) => f.kind === "scalar");
}

function dependsOnModels(model: DmmfModel): string[] {
  const deps: string[] = [];
  for (const f of model.fields) {
    if (f.kind === "object" && f.relationFromFields && f.relationFromFields.length) {
      if (f.type !== model.name) deps.push(f.type);
    }
  }
  return deps;
}

function modelsForExport(): DmmfModel[] {
  return Prisma.dmmf.datamodel.models.filter((m) => {
    if (ALWAYS_EXCLUDE.has(m.name) || OPTIONAL_EXCLUDE.has(m.name)) return false;
    if (m.name === "Lodge") return false; // handled separately
    return m.fields.some((f) => f.name === "lodgeId");
  });
}

function topoModels(): DmmfModel[] {
  const models = modelsForExport();
  const remaining = new Map(models.map((m) => [m.name, m]));
  const known = new Set<string>(["Lodge"]);
  const ordered: DmmfModel[] = [];
  while (remaining.size) {
    let progressed = false;
    for (const [name, model] of remaining) {
      const blocked = dependsOnModels(model).some((d) => remaining.has(d));
      if (!blocked) {
        ordered.push(model);
        known.add(name);
        remaining.delete(name);
        progressed = true;
      }
    }
    if (!progressed) {
      // cycle fallback: emit the rest
      for (const model of remaining.values()) ordered.push(model);
      break;
    }
  }
  return ordered;
}

function jsonSafe(value: unknown): unknown {
  if (value instanceof Date) return { $date: value.toISOString() };
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value && typeof value === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      o[k] = jsonSafe(v);
    }
    return o;
  }
  return value;
}

function fromJsonSafe(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fromJsonSafe);
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (typeof rec.$date === "string" && Object.keys(rec).length === 1) {
      return new Date(rec.$date);
    }
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) o[k] = fromJsonSafe(v);
    return o;
  }
  return value;
}

function rewriteHosts(value: unknown, fromOrigin: string | undefined, toOrigin: string | undefined): unknown {
  if (!fromOrigin) return value;
  if (value instanceof Date) return value;
  const from = fromOrigin.replace(/\/$/, "");
  if (!from.startsWith("http")) return value;
  const to = (toOrigin || "{{SITE_URL}}").replace(/\/$/, "");
  const rewrite = (s: string) => s.split(from).join(to);
  if (typeof value === "string") return rewrite(value);
  if (Array.isArray(value)) return value.map((v) => rewriteHosts(v, fromOrigin, toOrigin));
  if (value && typeof value === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      o[k] = rewriteHosts(v, fromOrigin, toOrigin);
    }
    return o;
  }
  return value;
}

function scrubTenant(raw: unknown): unknown {
  if (Array.isArray(raw)) return raw.map(scrubTenant);
  if (raw && typeof raw === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (NEVER_SECRET_NAME.test(k)) continue;
      if (typeof v === "string" && NEVER_SECRET_KEY.test(v)) continue;
      o[k] = scrubTenant(v);
    }
    return o;
  }
  return raw;
}

function appVersion(): string {
  try {
    const pkg = JSON.parse(
      readFileSync(path.join(process.cwd(), "package.json"), "utf8"),
    );
    return String(pkg.version || "0.0.0");
  } catch {
    return "0.0.0";
  }
}

function publicRoot() {
  return path.resolve(process.cwd(), "public");
}

function uploadRoot() {
  return path.resolve(process.env.UPLOAD_DIR || "./uploads");
}

function collectMedia(
  modelName: string,
  row: Record<string, unknown>,
  destMedia: string,
): { model: string; id: string; field: string; original: string; archivePath: string }[] {
  const refs: { model: string; id: string; field: string; original: string; archivePath: string }[] = [];
  const id = String(row.id || "");
  for (const field of PATH_FIELDS) {
    const val = row[field];
    if (typeof val !== "string" || !val) continue;
    let src: string | null = null;
    if (val.startsWith("/api/media/")) {
      // stored under upload root as <slug>/gallery/<file>
      const name = path.basename(val);
      const candidates = [
        path.join(uploadRoot(), String(process.env.TENANT_SLUG || ""), "gallery", name),
        path.join(uploadRoot(), "gallery", name),
      ];
      src = candidates.find((p) => existsSync(p)) || null;
    } else if (val.startsWith("/") && !val.startsWith("//")) {
      const inPublic = path.join(publicRoot(), val.replace(/^\//, ""));
      const inUpload = path.isAbsolute(val) ? val : path.join(uploadRoot(), val);
      if (existsSync(inPublic)) src = inPublic;
      else if (existsSync(inUpload)) src = inUpload;
    } else if (path.isAbsolute(val) && existsSync(val)) {
      // Only copy if it lives under the upload root (never walk the filesystem).
      const root = uploadRoot();
      if (val.startsWith(root + path.sep) || val === root) src = val;
    } else {
      const rel = path.join(uploadRoot(), val);
      if (existsSync(rel)) src = rel;
    }
    if (!src) continue;
    const archivePath = path.join("media", modelName, id, field, path.basename(src));
    const dest = path.join(destMedia, "..", archivePath);
    mkdirSync(path.dirname(dest), { recursive: true });
    cpSync(src, dest);
    refs.push({ model: modelName, id, field, original: val, archivePath });
  }
  return refs;
}

export async function exportLodge(opts: ExportOptions) {
  const key = opts.lodgeIdOrSlug.trim();
  const lodge = await prisma.lodge.findFirst({
    where: { OR: [{ id: key }, { slug: key }] },
  });
  if (!lodge) throw new Error(`Lodge not found: ${key}`);

  const siteOrigin = (
    opts.siteOrigin ||
    process.env.SITE_URL ||
    process.env.NEXTAUTH_URL ||
    ""
  ).replace(/\/$/, "");

  const staging = await mkdtemp(path.join(tmpdir(), "lodgeware-export-"));
  const mediaDir = path.join(staging, "media");
  mkdirSync(mediaDir, { recursive: true });

  let tenant: unknown = null;
  try {
    tenant = scrubTenant(loadTenantFile(lodge.slug));
  } catch {
    tenant = null;
  }
  writeFileSync(
    path.join(staging, "tenant.json"),
    JSON.stringify(tenant, null, 2) + "\n",
  );

  const data: Record<string, unknown[]> = {
    Lodge: [jsonSafe(rewriteHosts({ ...lodge }, siteOrigin, "{{SITE_URL}}")) as Record<string, unknown>],
  };
  const mediaIndex: {
    model: string;
    id: string;
    field: string;
    original: string;
    archivePath: string;
  }[] = [];
  const counts: Record<string, number> = { Lodge: 1 };

  for (const model of topoModels()) {
    const name = delegateName(model.name);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = await (prisma as any)[name].findMany({
      where: { lodgeId: lodge.id },
    });
    const cleaned = rows.map((row: Record<string, unknown>) => {
      const copy = { ...row };
      if (model.name === "User" && !opts.includeAuth) {
        for (const f of SECRET_USER_FIELDS) copy[f] = null;
      }
      mediaIndex.push(...collectMedia(model.name, copy, mediaDir));
      return jsonSafe(rewriteHosts(copy, siteOrigin, "{{SITE_URL}}"));
    });
    data[model.name] = cleaned;
    counts[model.name] = cleaned.length;
  }

  writeFileSync(path.join(staging, "data.json"), JSON.stringify(data) + "\n");
  writeFileSync(
    path.join(staging, "media-index.json"),
    JSON.stringify(mediaIndex, null, 2) + "\n",
  );

  const manifest = {
    format: FORMAT_NAME,
    formatVersion: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: appVersion(),
    source: {
      id: lodge.id,
      slug: lodge.slug,
      name: lodge.name,
      number: lodge.number,
    },
    includes: {
      auth: Boolean(opts.includeAuth),
      media: mediaIndex.length > 0,
    },
    counts,
    note: "Import remaps IDs. Password hashes are omitted unless this archive was built with --include-auth. Stripe and xAI keys are never included.",
  };
  writeFileSync(
    path.join(staging, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
  );

  const out = path.resolve(opts.outFile);
  mkdirSync(path.dirname(out), { recursive: true });
  const tar = spawnSync(
    "tar",
    ["-czf", out, "-C", staging, "manifest.json", "tenant.json", "data.json", "media-index.json", "media"],
    { stdio: "inherit" },
  );
  await rm(staging, { recursive: true, force: true });
  if (tar.status !== 0) throw new Error("tar failed");
  return { out, manifest };
}

function unpack(archive: string, dest: string) {
  mkdirSync(dest, { recursive: true });
  const tar = spawnSync("tar", ["-xzf", archive, "-C", dest], { stdio: "inherit" });
  if (tar.status !== 0) throw new Error("failed to unpack archive");
}

export async function importLodge(opts: ImportOptions) {
  const staging = await mkdtemp(path.join(tmpdir(), "lodgeware-import-"));
  try {
    unpack(opts.archiveFile, staging);
    const manifest = JSON.parse(readFileSync(path.join(staging, "manifest.json"), "utf8"));
    if (manifest.format !== FORMAT_NAME) {
      throw new Error(`Not a LodgeWare lodge archive (format=${manifest.format})`);
    }
    if (manifest.formatVersion !== FORMAT_VERSION) {
      throw new Error(`Unsupported formatVersion ${manifest.formatVersion}`);
    }
    const tenantRaw = JSON.parse(readFileSync(path.join(staging, "tenant.json"), "utf8"));
    const data = fromJsonSafe(
      JSON.parse(readFileSync(path.join(staging, "data.json"), "utf8")),
    ) as Record<string, Record<string, unknown>[]>;
    const mediaIndex = JSON.parse(
      readFileSync(path.join(staging, "media-index.json"), "utf8"),
    ) as { model: string; id: string; field: string; original: string; archivePath: string }[];

    const includeAuth = Boolean(opts.includeAuth && manifest.includes?.auth);
    const siteOrigin = (opts.siteOrigin || process.env.SITE_URL || process.env.NEXTAUTH_URL || "").replace(
      /\/$/,
      "",
    );

    const existing = await prisma.lodge.findUnique({ where: { slug: opts.slug } });
    if (existing) {
      throw new Error(
        `A lodge with slug "${opts.slug}" already exists in this database. Import into a fresh instance.`,
      );
    }

    const idMap = new Map<string, string>();
    const remap = (old: unknown): string | undefined => {
      if (typeof old !== "string" || !old) return old as undefined;
      if (!idMap.has(old)) idMap.set(old, createId());
      return idMap.get(old);
    };

    const sourceLodge = data.Lodge?.[0];
    if (!sourceLodge) throw new Error("Archive has no Lodge row");
    const newLodgeId = remap(sourceLodge.id)!;

    const lodgeData: Record<string, unknown> = { ...sourceLodge };
    lodgeData.id = newLodgeId;
    lodgeData.slug = opts.slug;
    // Drop relation arrays if they were included
    for (const k of Object.keys(lodgeData)) {
      if (Array.isArray(lodgeData[k]) && k[0] === k[0].toLowerCase()) {
        // keep scalar only — relation arrays won't be in scalar dump anyway
      }
    }
    const restoredLodge = rewriteHosts(lodgeData, "{{SITE_URL}}", siteOrigin || "{{SITE_URL}}");
    await prisma.lodge.create({ data: restoredLodge as never });

    const createdCounts: Record<string, number> = { Lodge: 1 };

    for (const model of topoModels()) {
      const rows = data[model.name] || [];
      const scalars = new Set(scalarFields(model).map((f) => f.name));
      for (const row of rows) {
        const next: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          if (!scalars.has(k)) continue;
          if (model.name === "User" && SECRET_USER_FIELDS.includes(k as (typeof SECRET_USER_FIELDS)[number])) {
            next[k] = includeAuth ? v : null;
            continue;
          }
          if (k === "lodgeId") {
            next.lodgeId = newLodgeId;
            continue;
          }
          if (shouldRemapField(k)) {
            next[k] = v == null ? null : remap(v);
            continue;
          }
          next[k] = v;
        }
        const withHost = rewriteHosts(next, "{{SITE_URL}}", siteOrigin || "{{SITE_URL}}");
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (prisma as any)[delegateName(model.name)].create({ data: withHost });
      }
      createdCounts[model.name] = rows.length;
    }

    // Media: copy into the target upload dir and rewrite paths for uploaded files.
    const dataDir = opts.dataDir || process.env.LODGEWARE_DATA || "";
    const destUploads = path.resolve(process.env.UPLOAD_DIR || (dataDir ? path.join(dataDir, "uploads") : "./uploads"));
    mkdirSync(destUploads, { recursive: true });

    for (const ref of mediaIndex) {
      const src = path.join(staging, ref.archivePath);
      if (!existsSync(src)) continue;
      const newId = idMap.get(ref.id) || ref.id;
      if (ref.original.startsWith("/gallery/") || ref.original.startsWith("/portraits/")) {
        // Packaged public assets: keep the same public URL (they ship with the app).
        continue;
      }
      const ext = path.extname(ref.archivePath) || path.extname(ref.original) || "";
      const destRel = path.join(opts.slug, "gallery", `${newId}${ext || path.basename(ref.archivePath)}`);
      const dest = path.join(destUploads, destRel);
      mkdirSync(path.dirname(dest), { recursive: true });
      cpSync(src, dest);
      let newPath: string;
      if (ref.field === "imagePath") {
        newPath = `/api/media/gallery/${newId}${ext}`;
      } else {
        newPath = dest;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (prisma as any)[delegateName(ref.model)].update({
        where: { id: newId },
        data: { [ref.field]: newPath },
      });
    }

    // Tenant file
    const tenant = scrubTenant(tenantRaw) as Record<string, unknown> | null;
    if (tenant && typeof tenant === "object") {
      tenant.slug = opts.slug;
      const destTenant = process.env.TENANT_FILE
        || (dataDir ? path.join(dataDir, "tenant.json") : tenantConfigPath(opts.slug));
      mkdirSync(path.dirname(destTenant), { recursive: true });
      writeFileSync(destTenant, JSON.stringify(tenant, null, 2) + "\n");
    }

    return {
      manifest,
      slug: opts.slug,
      lodgeId: newLodgeId,
      counts: createdCounts,
      includeAuth,
    };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export { getTenantSlug };
