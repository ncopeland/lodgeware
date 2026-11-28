import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  deriveState,
  findJurisdiction,
  overlayDefined,
  publicCopyFromEntry,
  petitionFromEntry,
  resolveJurisdiction,
  stateFromZip,
  usualStyleForState,
} from "../src/lib/jurisdiction";
import { defaultFooterLine, defaultHeaderLine, getPublicCopy } from "../src/lib/public-copy";
import { resolvePetitionConfig } from "../src/lib/petition";
import { JURISDICTIONS } from "../src/lib/jurisdiction-registry";
import type { TenantConfig } from "../src/lib/tenant";

afterEach(() => {
  // no env mutations in these tests
});

function sample(over: Partial<TenantConfig> = {}): TenantConfig {
  return {
    slug: "sample",
    name: "Sample Lodge",
    number: "42",
    jurisdiction: "Grand Lodge of Example",
    city: "Springfield",
    state: "IL",
    timezone: "America/Chicago",
    branding: { primary: "#111", accent: "#222", bg: "#fff", ink: "#000" },
    modules: {} as TenantConfig["modules"],
    meeting: { stated: "First Tuesday", time: "7:00 PM" },
    address: { street: "1 Main St", city: "Springfield", state: "IL", zip: "62701" },
    mailing: { street: "PO Box 1", city: "Springfield", state: "IL", zip: "62701" },
    contact: { phone: "555-0100", email: "info@example.com" },
    authentikGroups: {},
    ...over,
  };
}

describe("jurisdiction registry", () => {
  it("fills Iowa mainstream fields from the Grand Lodge registry", () => {
    const resolved = resolveJurisdiction({ state: "IA", affiliation: "af_am" }, { log: false });
    assert.equal(resolved.entry?.name, "Grand Lodge of Iowa A.F. & A.M.");
    assert.equal(resolved.entry?.website, "https://www.grandlodgeofiowa.org/");
    const copy = publicCopyFromEntry(resolved.entry);
    assert.equal(copy.jurisdictionUrl, "https://www.grandlodgeofiowa.org/");
    assert.equal(copy.jurisdictionLinkText, "Grand Lodge of Iowa");
    assert.equal(copy.petitionJurisdictionLabel, "the official Grand Lodge of Iowa");
    assert.equal(copy.petitionPdfIntro, "Official fillable PDF from Grand Lodge of Iowa.");
    assert.equal(copy.jurisdictionPathUrl, "https://www.grandlodgeofiowa.org/path-to-membership");
    assert.equal(copy.jurisdictionPathLinkText, "Grand Lodge path to membership");
    assert.equal(copy.whatIsMasonryJurisdictionText, "Grand Lodge of Iowa");
    const petition = petitionFromEntry(resolved.entry);
    assert.equal(petition.preset, "iowa-form-8");
    assert.equal(petition.pdfPath, "/forms/Form-8-Petition-for-Membership.pdf");
  });

  it("selects the Prince Hall Grand Lodge of Iowa, not the mainstream Iowa GL", () => {
    const resolved = resolveJurisdiction({ state: "IA", affiliation: "pha" }, { log: false });
    assert.equal(resolved.entry?.family, "pha");
    assert.match(resolved.entry?.name ?? "", /Prince Hall Grand Lodge of Iowa/);
    assert.ok(!/Grand Lodge of Iowa A\.F/.test(resolved.entry?.name ?? ""));
    assert.equal(resolved.entry?.website, "https://www.mwphglia.org/");
    assert.equal(resolved.entry?.petitionPreset, undefined);
  });

  it("uses a shared PHA Grand Lodge when a state is listed in alsoServes", () => {
    const ut = findJurisdiction("UT", "pha");
    assert.equal(ut?.state, "CO");
    assert.ok(ut?.alsoServes?.includes("UT"));
  });

  it("does not apply the registry when jurisdictionAuto is false", () => {
    const resolved = resolveJurisdiction(
      { state: "IA", affiliation: "af_am", jurisdictionAuto: false },
      { log: false },
    );
    assert.equal(resolved.entry, null);
    const tenant = sample({
      state: "IA",
      city: "Example City",
      jurisdictionAuto: false,
      publicCopy: {},
    });
    const copy = publicCopyFromEntry(resolved.entry);
    assert.equal(copy.jurisdictionPathUrl, undefined);
    // getPublicCopy would still need a loaded file for path resolution; test overlay here
    const merged = { ...copy, ...(tenant.publicCopy ?? {}) };
    assert.equal(merged.jurisdictionUrl, undefined);
  });

  it("lets an explicit empty publicCopy field suppress a registry footer link", () => {
    const resolved = resolveJurisdiction({ state: "IA", affiliation: "af_am" }, { log: false });
    const merged = overlayDefined(publicCopyFromEntry(resolved.entry), {
      jurisdictionUrl: "",
      jurisdictionLinkText: "",
    });
    assert.equal(merged.jurisdictionUrl, "");
    assert.equal(merged.jurisdictionLinkText, "");
  });

  it("lets an explicit publicCopy override win over the registry", () => {
    const resolved = resolveJurisdiction({ state: "IA", affiliation: "af_am" }, { log: false });
    const merged = overlayDefined(publicCopyFromEntry(resolved.entry), {
      jurisdictionLinkText: "Iowa Grand Lodge",
    });
    assert.equal(merged.jurisdictionLinkText, "Iowa Grand Lodge");
    assert.equal(merged.jurisdictionUrl, "https://www.grandlodgeofiowa.org/");
  });

  it("falls back to neutral defaults and reports a note for an unknown state", () => {
    const resolved = resolveJurisdiction({ state: "ZZ" }, { log: false });
    assert.equal(resolved.entry, null);
    assert.match(resolved.note ?? "", /No registry entry for state=ZZ/);
    const petition = resolvePetitionConfig(petitionFromEntry(resolved.entry));
    assert.equal(petition.preset, "generic");
    assert.equal(petition.pdfEnabled, false);
  });

  it("derives state from ZIP when tenant.state is missing", () => {
    const derived = deriveState({
      address: { zip: "50000" },
    });
    assert.equal(derived.state, "IA");
    assert.equal(derived.source, "zip");
    assert.equal(stateFromZip("02115"), "MA");
    assert.equal(stateFromZip("20147"), "VA");
    assert.equal(stateFromZip("20001"), "DC");
  });

  it("prefers tenant.state over address or ZIP", () => {
    const derived = deriveState({
      state: "TX",
      address: { state: "IA", zip: "50000" },
    });
    assert.equal(derived.state, "TX");
    assert.equal(derived.source, "tenant.state");
  });

  it("knows the usual mainstream style for Iowa and does not invent a petition form for Texas", () => {
    assert.equal(usualStyleForState("IA"), "A.F. & A.M.");
    assert.equal(usualStyleForState("TX"), "A.F. & A.M.");
    assert.equal(usualStyleForState("PA"), "F. & A.M.");
    assert.equal(usualStyleForState("SC"), "A.F.M.");
    assert.equal(usualStyleForState("DC"), "F.A.A.M.");
    const tx = findJurisdiction("TX", "mainstream");
    assert.ok(tx?.website);
    assert.equal(tx?.petitionPreset, undefined);
    assert.equal(tx?.pathToMembershipUrl, undefined);
  });

  it("does not put a typographic style into header/footer defaults until one is stored", () => {
    const tenant = sample({ state: "IL", publicCopy: {} });
    assert.equal(defaultHeaderLine(tenant), "Springfield, IL");
    assert.equal(defaultFooterLine(tenant), "Sample Lodge No. 42 · Springfield, IL");
  });

  it("uses a stored style in header/footer defaults", () => {
    const tenant = sample({
      state: "IA",
      city: "Example City",
      affiliation: "af_am",
      style: "A.F. & A.M.",
      publicCopy: {},
    });
    assert.equal(defaultHeaderLine(tenant), "A.F. & A.M. · Example City, IA");
    assert.equal(defaultFooterLine(tenant), "Sample Lodge No. 42 A.F. & A.M. · Example City, IA");
  });

  it("honors the Iowa form when a tenant petition omits form but the registry/preset says iowa-form-8", () => {
    const resolved = resolveJurisdiction({ state: "IA", affiliation: "af_am" }, { log: false });
    const raw = overlayDefined(petitionFromEntry(resolved.entry), {
      enabled: true,
      pdfEnabled: false,
      onlineEnabled: true,
    });
    const cfg = resolvePetitionConfig(raw);
    const labels = cfg.form.sections.flatMap((sec) => sec.fields.map((f) => f.label));
    assert.ok(labels.includes("Lodge city (Iowa)"), labels.join(" | "));
    assert.ok(labels.includes("I have resided in Iowa continuously since"), labels.join(" | "));
  });

  it("includes every US state plus DC in the mainstream registry", () => {
    const mainstream = new Set(
      JURISDICTIONS.filter((e) => e.family === "mainstream").map((e) => e.state),
    );
    assert.ok(mainstream.has("IA"));
    assert.ok(mainstream.has("DC"));
    assert.ok(mainstream.has("PR"));
    assert.ok(mainstream.size >= 51);
  });
});
