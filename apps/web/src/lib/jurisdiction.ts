/**
 * Resolve a lodge's Grand Lodge from its state (or address / ZIP) and
 * affiliation (mainstream vs Prince Hall). Explicit tenant publicCopy
 * and petition fields always win over registry defaults.
 */
import {
  JURISDICTIONS,
  type JurisdictionEntry,
  type JurisdictionFamily,
} from "@/lib/jurisdiction-registry";
import type { PublicCopy } from "@/lib/public-copy";
import type { PetitionConfig } from "@/lib/petition";

export type AffiliationChoice = "af_am" | "f_am" | "pha" | "other";

export const AFFILIATION_STYLES: Record<Exclude<AffiliationChoice, "other" | "pha">, string> = {
  af_am: "A.F. & A.M.",
  f_am: "F. & A.M.",
};

export type JurisdictionHints = {
  state?: string | null;
  city?: string | null;
  zip?: string | null;
  address?: { state?: string | null; city?: string | null; zip?: string | null } | null;
  mailing?: { state?: string | null; city?: string | null; zip?: string | null } | null;
  affiliation?: AffiliationChoice | null;
  style?: string | null;
  /** When false, skip the registry (test / sample tenants). Default true. */
  jurisdictionAuto?: boolean | null;
};

export type ResolvedJurisdiction = {
  state: string | null;
  stateSource: "tenant.state" | "address.state" | "mailing.state" | "zip" | "none";
  family: JurisdictionFamily | null;
  entry: JurisdictionEntry | null;
  style: string | null;
  note: string | null;
};

const LOG_PREFIX = "[lodgeware:jurisdiction]";

/** USPS 3-digit ZIP prefix ranges → state. Offline, no paid API. */
const ZIP3_RANGES: [number, number, string][] = [
  [5, 5, "NY"],
  [6, 9, "PR"],
  [10, 27, "MA"],
  [28, 29, "RI"],
  [30, 38, "NH"],
  [39, 49, "ME"],
  [50, 59, "VT"],
  [60, 69, "CT"],
  [70, 89, "NJ"],
  [100, 149, "NY"],
  [150, 196, "PA"],
  [197, 199, "DE"],
  [200, 200, "DC"],
  [201, 201, "VA"],
  [202, 205, "DC"],
  [206, 219, "MD"],
  [220, 246, "VA"],
  [247, 268, "WV"],
  [270, 289, "NC"],
  [290, 299, "SC"],
  [300, 319, "GA"],
  [320, 349, "FL"],
  [350, 369, "AL"],
  [370, 385, "TN"],
  [386, 397, "MS"],
  [398, 399, "GA"],
  [400, 427, "KY"],
  [430, 459, "OH"],
  [460, 479, "IN"],
  [480, 499, "MI"],
  [500, 529, "IA"],
  [530, 549, "WI"],
  [550, 567, "MN"],
  [570, 577, "SD"],
  [580, 588, "ND"],
  [590, 599, "MT"],
  [600, 629, "IL"],
  [630, 658, "MO"],
  [660, 679, "KS"],
  [680, 693, "NE"],
  [700, 714, "LA"],
  [716, 729, "AR"],
  [730, 749, "OK"],
  [733, 733, "TX"],
  [750, 799, "TX"],
  [800, 816, "CO"],
  [820, 831, "WY"],
  [832, 838, "ID"],
  [840, 847, "UT"],
  [850, 865, "AZ"],
  [870, 884, "NM"],
  [885, 885, "TX"],
  [889, 898, "NV"],
  [900, 961, "CA"],
  [967, 968, "HI"],
  [970, 979, "OR"],
  [980, 994, "WA"],
  [995, 999, "AK"],
];

const ZIP3_EXCEPTIONS: Record<string, string> = {
  // 055 is the IRS prefix used for Massachusetts (Andover).
  "055": "MA",
};

export function normalizeState(raw?: string | null): string | null {
  const s = (raw ?? "").trim().toUpperCase();
  if (!s) return null;
  const aliases: Record<string, string> = {
    IOWA: "IA",
    "DISTRICT OF COLUMBIA": "DC",
    "WASHINGTON DC": "DC",
    "WASHINGTON D.C.": "DC",
    "PUERTO RICO": "PR",
    ALABAMA: "AL",
    ALASKA: "AK",
    ARIZONA: "AZ",
    ARKANSAS: "AR",
    CALIFORNIA: "CA",
    COLORADO: "CO",
    CONNECTICUT: "CT",
    DELAWARE: "DE",
    FLORIDA: "FL",
    GEORGIA: "GA",
    HAWAII: "HI",
    IDAHO: "ID",
    ILLINOIS: "IL",
    INDIANA: "IN",
    KANSAS: "KS",
    KENTUCKY: "KY",
    LOUISIANA: "LA",
    MAINE: "ME",
    MARYLAND: "MD",
    MASSACHUSETTS: "MA",
    MICHIGAN: "MI",
    MINNESOTA: "MN",
    MISSISSIPPI: "MS",
    MISSOURI: "MO",
    MONTANA: "MT",
    NEBRASKA: "NE",
    NEVADA: "NV",
    "NEW HAMPSHIRE": "NH",
    "NEW JERSEY": "NJ",
    "NEW MEXICO": "NM",
    "NEW YORK": "NY",
    "NORTH CAROLINA": "NC",
    "NORTH DAKOTA": "ND",
    OHIO: "OH",
    OKLAHOMA: "OK",
    OREGON: "OR",
    PENNSYLVANIA: "PA",
    "RHODE ISLAND": "RI",
    "SOUTH CAROLINA": "SC",
    "SOUTH DAKOTA": "SD",
    TENNESSEE: "TN",
    TEXAS: "TX",
    UTAH: "UT",
    VERMONT: "VT",
    VIRGINIA: "VA",
    WASHINGTON: "WA",
    "WEST VIRGINIA": "WV",
    WISCONSIN: "WI",
    WYOMING: "WY",
  };
  if (s.length === 2 && /^[A-Z]{2}$/.test(s)) return s;
  return aliases[s] ?? null;
}

/** Map a US ZIP or ZIP+4 to a two-letter state using an offline prefix table. */
export function stateFromZip(raw?: string | null): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length < 3) return null;
  const prefix = digits.slice(0, 3);
  if (ZIP3_EXCEPTIONS[prefix]) return ZIP3_EXCEPTIONS[prefix];
  const n = Number(prefix);
  if (!Number.isFinite(n)) return null;
  for (const [lo, hi, st] of ZIP3_RANGES) {
    if (n >= lo && n <= hi) return st;
  }
  return null;
}

export function familyFromAffiliation(
  affiliation?: AffiliationChoice | null,
): JurisdictionFamily | null {
  if (affiliation === "pha") return "pha";
  if (affiliation === "other") return null;
  // Unset, af_am, and f_am all resolve the state's mainstream Grand Lodge.
  return "mainstream";
}

export function findJurisdiction(
  state: string,
  family: JurisdictionFamily,
): JurisdictionEntry | null {
  const st = state.toUpperCase();
  const exact = JURISDICTIONS.find((e) => e.state === st && e.family === family);
  if (exact) return exact;
  if (family === "pha") {
    const shared = JURISDICTIONS.find(
      (e) => e.family === "pha" && e.alsoServes?.includes(st),
    );
    if (shared) return shared;
  }
  return null;
}

export function usualStyleForState(state?: string | null): string | null {
  const st = normalizeState(state);
  if (!st) return null;
  return findJurisdiction(st, "mainstream")?.usualStyle ?? null;
}

export function styleFromAffiliation(
  affiliation?: AffiliationChoice | null,
  custom?: string | null,
  _state?: string | null,
): string | null {
  const customTrim = (custom ?? "").trim();
  if (customTrim) return customTrim;
  if (affiliation === "af_am") return AFFILIATION_STYLES.af_am;
  if (affiliation === "f_am") return AFFILIATION_STYLES.f_am;
  if (affiliation === "pha") return customTrim || null;
  if (affiliation === "other") return customTrim || null;
  // Do not infer a typographic style from state alone — that waits for
  // /setup or Website settings so existing unconfigured tenants stay neutral.
  return null;
}

type StateSource = ResolvedJurisdiction["stateSource"];

export function deriveState(hints: JurisdictionHints): {
  state: string | null;
  source: StateSource;
} {
  const fromTenant = normalizeState(hints.state);
  if (fromTenant) return { state: fromTenant, source: "tenant.state" };
  const fromAddress = normalizeState(hints.address?.state);
  if (fromAddress) return { state: fromAddress, source: "address.state" };
  const fromMailing = normalizeState(hints.mailing?.state);
  if (fromMailing) return { state: fromMailing, source: "mailing.state" };
  for (const zip of [hints.zip, hints.address?.zip, hints.mailing?.zip]) {
    const fromZip = stateFromZip(zip);
    if (fromZip) return { state: fromZip, source: "zip" };
  }
  return { state: null, source: "none" };
}

export function resolveJurisdiction(
  hints: JurisdictionHints,
  opts?: { log?: boolean },
): ResolvedJurisdiction {
  const log = opts?.log !== false;
  const auto = hints.jurisdictionAuto !== false;
  const style = (hints.style ?? "").trim() || null;

  if (!auto) {
    return {
      state: deriveState(hints).state,
      stateSource: deriveState(hints).source,
      family: familyFromAffiliation(hints.affiliation),
      entry: null,
      style: styleFromAffiliation(hints.affiliation, hints.style, deriveState(hints).state),
      note: "Jurisdiction auto-resolution is off for this tenant (jurisdictionAuto=false).",
    };
  }

  const { state, source } = deriveState(hints);
  const family = familyFromAffiliation(hints.affiliation);

  if (!state) {
    const note =
      "No lodge state could be determined from tenant.state, address, mailing, or ZIP; using lodge-neutral defaults.";
    if (log) console.warn(`${LOG_PREFIX} ${note}`);
    return {
      state: null,
      stateSource: "none",
      family,
      entry: null,
      style: styleFromAffiliation(hints.affiliation, hints.style, null),
      note,
    };
  }

  if (!family) {
    const note = `Affiliation is "other" for state=${state}; not attaching a Grand Lodge from the registry.`;
    if (log) console.warn(`${LOG_PREFIX} ${note}`);
    return {
      state,
      stateSource: source,
      family: null,
      entry: null,
      style: styleFromAffiliation(hints.affiliation, hints.style, state),
      note,
    };
  }

  const entry = findJurisdiction(state, family);
  if (!entry) {
    const note = `No registry entry for state=${state} family=${family}; using lodge-neutral defaults. Add an entry to apps/web/src/lib/jurisdiction-registry.ts (see docs/jurisdictions.md).`;
    if (log) console.warn(`${LOG_PREFIX} ${note}`);
    return {
      state,
      stateSource: source,
      family,
      entry: null,
      style: styleFromAffiliation(hints.affiliation, hints.style, state),
      note,
    };
  }

  return {
    state,
    stateSource: source,
    family,
    entry,
    style: styleFromAffiliation(hints.affiliation, hints.style, state),
    note: null,
  };
}

export function publicCopyFromEntry(entry: JurisdictionEntry | null): Partial<PublicCopy> {
  if (!entry) return {};
  const out: Partial<PublicCopy> = {};
  if (entry.website) {
    out.jurisdictionUrl = entry.website;
    out.jurisdictionLinkText = entry.shortName;
  }
  if (entry.pathToMembershipUrl) {
    out.jurisdictionPathUrl = entry.pathToMembershipUrl;
    out.jurisdictionPathLinkText =
      entry.pathToMembershipLinkText ?? "Grand Lodge path to membership";
  }
  if (entry.whatIsMasonryText) {
    out.whatIsMasonryJurisdictionText = entry.whatIsMasonryText;
  }
  if (entry.petitionJurisdictionLabel) {
    out.petitionJurisdictionLabel = entry.petitionJurisdictionLabel;
  }
  if (entry.petitionPdfIntro) {
    out.petitionPdfIntro = entry.petitionPdfIntro;
  }
  return out;
}

export function petitionFromEntry(
  entry: JurisdictionEntry | null,
): Partial<PetitionConfig> {
  if (!entry) return {};
  const out: Partial<PetitionConfig> = {};
  if (entry.petitionPreset) out.preset = entry.petitionPreset;
  if (entry.petitionPdfPath) out.pdfPath = entry.petitionPdfPath;
  if (typeof entry.petitionPdfEnabled === "boolean") {
    out.pdfEnabled = entry.petitionPdfEnabled;
  }
  return out;
}

/** Overlay tenant overrides on registry defaults. `undefined` keeps the default; empty string wins. */
export function overlayDefined<T extends object>(base: T, over?: Partial<T> | null): T {
  const out = { ...base };
  if (!over) return out;
  for (const key of Object.keys(over) as (keyof T)[]) {
    const value = over[key];
    if (value !== undefined) {
      (out as Record<string, unknown>)[key as string] = value as unknown;
    }
  }
  return out;
}

export function hintsFromTenant(tenant: {
  state?: string | null;
  city?: string | null;
  affiliation?: AffiliationChoice | null;
  style?: string | null;
  jurisdictionAuto?: boolean | null;
  address?: { state?: string | null; city?: string | null; zip?: string | null } | null;
  mailing?: { state?: string | null; city?: string | null; zip?: string | null } | null;
}): JurisdictionHints {
  return {
    state: tenant.state,
    city: tenant.city,
    zip: tenant.address?.zip ?? tenant.mailing?.zip,
    address: tenant.address,
    mailing: tenant.mailing,
    affiliation: tenant.affiliation,
    style: tenant.style,
    jurisdictionAuto: tenant.jurisdictionAuto,
  };
}
