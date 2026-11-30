import { existsSync, readFileSync } from "fs";
import path from "path";
import { prisma } from "@/lib/db";
import {
  DEFAULT_PETITION,
  resolvePetitionConfig,
  type PetitionConfig,
} from "@/lib/petition";
import {
  hintsFromTenant,
  overlayDefined,
  petitionFromEntry,
  resolveJurisdiction,
  type AffiliationChoice,
} from "@/lib/jurisdiction";
import {
  DEFAULT_GRANDVIEW,
  type IntegrationsConfig,
} from "@/lib/source-of-truth";

export type LodgeModuleFlags = {
  trestleboard: boolean;
  calendar: boolean;
  minutes: boolean;
  officers: boolean;
  roster: boolean;
  dues: boolean;
  pipeline: boolean;
  tasks: boolean;
  chat: boolean;
  /** Stripe / Pay Now / petition fee checkout. Off unless a lodge opts in. */
  stripe: boolean;
  /** Officer-only Super Intelligent Secretary (SISec). */
  ai_assistant: boolean;
};

export type TenantConfig = {
  slug: string;
  name: string;
  number: string;
  jurisdiction: string;
  city: string;
  state: string;
  timezone: string;
  branding: {
    primary: string;
    accent: string;
    bg: string;
    ink: string;
    /**
     * Optional lodge emblem or logo, as a site-relative path
     * (for example /api/media/site/logo.png). When omitted, the default
     * emblem-free LodgeWare mark is shown. LodgeWare does not ship a
     * Masonic emblem; each lodge supplies its own if it wants one.
     */
    mark?: string;
  };
  modules: LodgeModuleFlags;
  /** When false, the home page does not show the officers list. Default: show the list when a heading is set. */
  homeOfficersList?: boolean;
  integrations?: IntegrationsConfig;
  /** Online dues pipes — see docs/payments.md. Off by default. */
  payments?: {
    enabled: boolean;
    currency?: string;
    allowPartial?: boolean;
    allowCashCheck?: boolean;
    providers?: {
      stripe?: {
        enabled: boolean;
        mode?: "checkout";
        publishableKeyEnv?: string;
        secretKeyEnv?: string;
        webhookSecretEnv?: string;
        statementDescriptor?: string;
      };
      paypal?: {
        enabled: boolean;
        clientIdEnv?: string;
        secretEnv?: string;
        webhookIdEnv?: string;
        mode?: "sandbox" | "live";
      };
    };
  };
  /** Public join / petition — configurable per lodge (see lib/petition.ts). */
  petition?: Partial<PetitionConfig>;
  meeting: { stated: string; time: string; notes?: string };
  address: {
    street: string;
    city: string;
    state: string;
    zip: string;
    venueNote?: string;
  };
  mailing: {
    street: string;
    city: string;
    state: string;
    zip: string;
  };
  contact: {
    phone: string;
    email: string;
    /** When false, never render phone/email on public pages (form only). */
    public?: boolean;
    source?: string;
  };
  /**
   * Identity-provider group name for each portal role. Every key is optional.
   * Legacy keys member, officer, admin, wm, sw, jw, treasurer, secretary, sd,
   * and jd still work. Optional keys are the portal codes: PM, MM, EA, FC, WM,
   * SW, JW, SD, JD, SS, JS, SEC, TREAS, CHAP, WEBM. member is not MM. officer
   * is not PM. A lodge that names groups lodgeware-<slug>-<role> can add
   * the same kind of entry for pm. LodgeWare does not create the groups.
   */
  authentikGroups: Record<string, string>;
  /** Public wording so a lodge can match its current site verbatim. */
  publicCopy?: import("@/lib/public-copy").PublicCopy;
  /**
   * Lodge style / affiliation chosen in /setup or Website settings.
   * Selects mainstream vs Prince Hall Grand Lodge for the lodge's state.
   */
  affiliation?: AffiliationChoice;
  /** Typographic style shown in header/footer/meta when publicCopy omits those lines. */
  style?: string;
  /**
   * When false, do not apply the jurisdiction registry (used by sample/test tenants).
   * Default: true.
   */
  jurisdictionAuto?: boolean;
};

const DEFAULT_MODULES: LodgeModuleFlags = {
  trestleboard: true,
  calendar: true,
  minutes: true,
  officers: true,
  roster: true,
  dues: true,
  pipeline: true,
  tasks: true,
  chat: true,
  stripe: false,
  ai_assistant: false,
};

function normalizeModules(raw: Partial<LodgeModuleFlags> | undefined): LodgeModuleFlags {
  return {
    ...DEFAULT_MODULES,
    ...(raw ?? {}),
    stripe: raw?.stripe ?? false,
    ai_assistant: raw?.ai_assistant ?? false,
  };
}

/** Repo root that contains tenants/<slug>.json. */
export function getLodgewareRoot(): string {
  if (process.env.LODGEWARE_ROOT) {
    return process.env.LODGEWARE_ROOT;
  }
  const fromWeb = path.resolve(process.cwd(), "..", "..");
  if (existsSync(path.join(fromWeb, "tenants"))) {
    return fromWeb;
  }
  const fromCwd = process.cwd();
  if (existsSync(path.join(fromCwd, "tenants"))) {
    return fromCwd;
  }
  throw new Error(
    "Cannot locate the LodgeWare tenants/ directory. Set LODGEWARE_ROOT to the repo root.",
  );
}

/** Per-instance state directory (tenant.json, db, uploads, .env). */
export function getLodgeDataDir(): string | null {
  const d = process.env.LODGEWARE_DATA?.trim();
  return d || null;
}

export function tenantConfigPath(slug = getTenantSlug()): string {
  const explicit = process.env.TENANT_FILE?.trim();
  if (explicit) return explicit;
  const data = getLodgeDataDir();
  if (data) {
    const p = path.join(data, "tenant.json");
    if (existsSync(p)) return p;
  }
  return path.join(getLodgewareRoot(), "tenants", `${slug}.json`);
}

let cached: TenantConfig | null = null;

export function getTenantSlug(): string {
  const explicit = process.env.TENANT_SLUG?.trim();
  if (explicit) return explicit;
  const fileOverride = process.env.TENANT_FILE?.trim();
  const dataDir = getLodgeDataDir();
  const candidate = fileOverride || (dataDir ? path.join(dataDir, "tenant.json") : "");
  if (candidate && existsSync(candidate)) {
    const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { slug?: unknown };
    if (typeof parsed.slug === "string" && parsed.slug.trim()) {
      return parsed.slug.trim();
    }
  }
  throw new Error(
    "TENANT_SLUG environment variable is required (refusing to fall back to a default lodge).",
  );
}

export function loadTenantFile(slug = getTenantSlug()): TenantConfig {
  if (cached && cached.slug === slug) return cached;
  const p = tenantConfigPath(slug);
  if (!existsSync(p)) {
    throw new Error(`Tenant config not found for slug=${slug} (looked at ${p})`);
  }
  const raw = JSON.parse(readFileSync(p, "utf8")) as TenantConfig;
  if (!raw.integrations) {
    raw.integrations = { grandview: { ...DEFAULT_GRANDVIEW } };
  }
  raw.modules = normalizeModules(raw.modules);
  cached = raw;
  return cached;
}

/** Bust the process-local cache (tests / seed). */
export function clearTenantCache() {
  cached = null;
}

export function getIntegrations() {
  return loadTenantFile().integrations ?? { grandview: { ...DEFAULT_GRANDVIEW } };
}

export function getPetitionConfig(): PetitionConfig {
  const tenant = loadTenantFile();
  const resolved = resolveJurisdiction(hintsFromTenant(tenant));
  const fromRegistry = petitionFromEntry(resolved.entry);
  // Do not spread DEFAULT_PETITION here — its generic `form` would mask an
  // Iowa (or other) preset supplied by the registry or tenant.petition.
  const raw = overlayDefined(fromRegistry, tenant.petition ?? null);
  return resolvePetitionConfig(raw, tenant.publicCopy?.petitionFeeHelp);
}

export function getModules(lodge?: { [k: string]: unknown } | null): LodgeModuleFlags {
  const fromFile = loadTenantFile().modules;
  if (!lodge) return fromFile;
  const flag = (fileVal: boolean, dbKey: string) => {
    const v = lodge[dbKey];
    return typeof v === "boolean" ? v : fileVal;
  };
  return {
    trestleboard: flag(fromFile.trestleboard, "moduleTrestleboard"),
    calendar: flag(fromFile.calendar, "moduleCalendar"),
    minutes: flag(fromFile.minutes, "moduleMinutes"),
    officers: flag(fromFile.officers, "moduleOfficers"),
    roster: flag(fromFile.roster, "moduleRoster"),
    dues: flag(fromFile.dues, "moduleDues"),
    pipeline: flag(fromFile.pipeline, "modulePipeline"),
    tasks: flag(fromFile.tasks, "moduleTasks"),
    chat: flag(fromFile.chat, "moduleChat"),
    stripe: flag(fromFile.stripe, "moduleStripe"),
    ai_assistant: flag(fromFile.ai_assistant, "moduleAiAssistant"),
  };
}

export function isStripeEnabled(lodge?: { [k: string]: unknown } | null): boolean {
  const modules = getModules(lodge);
  if (!modules.stripe) return false;
  const payments = loadTenantFile().payments;
  // Module flag is the product switch. Provider config must also be on and keys present later.
  return payments?.enabled !== false;
}

export async function getLodge() {
  const slug = getTenantSlug();
  const lodge = await prisma.lodge.findUnique({ where: { slug } });
  if (!lodge) throw new Error(`Lodge not seeded: ${slug}`);
  return lodge;
}

/** Whether the home page shows the officers list. Default is on. */
export function isHomeOfficersListVisible(tenant?: TenantConfig | null): boolean {
  if (!tenant) return true;
  return tenant.homeOfficersList !== false;
}
