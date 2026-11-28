import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  SETTINGS_SECTIONS,
  SettingsError,
  applySettings,
  currentValues,
  type LodgeSettingsRow,
  type SettingsValues,
} from "../src/lib/site-settings";
import type { TenantConfig } from "../src/lib/tenant";

function loadTenant(slug: string): TenantConfig {
  return JSON.parse(
    readFileSync(path.join(__dirname, "..", "..", "..", "tenants", `${slug}.json`), "utf8"),
  ) as TenantConfig;
}

function lodgeFrom(t: TenantConfig): LodgeSettingsRow {
  return {
    name: t.name,
    number: t.number,
    city: t.city,
    state: t.state,
    timezone: t.timezone,
    primaryColor: t.branding.primary,
    accentColor: t.branding.accent,
    bgColor: t.branding.bg,
    inkColor: t.branding.ink,
    statedMeeting: t.meeting?.stated ?? null,
    meetingTime: t.meeting?.time ?? null,
    meetingNotes: t.meeting?.notes ?? null,
    street: t.address?.street ?? null,
    zip: t.address?.zip ?? null,
    venueNote: t.address?.venueNote ?? null,
    mailingStreet: t.mailing?.street ?? null,
    mailingCity: t.mailing?.city ?? null,
    mailingState: t.mailing?.state ?? null,
    mailingZip: t.mailing?.zip ?? null,
    phone: t.contact?.phone ?? null,
    email: t.contact?.email ?? null,
  };
}

/** Simulate a browser submit of the prefilled form (checkboxes absent when off). */
function formOf(values: SettingsValues, overrides: Record<string, string | null> = {}) {
  const m = new Map<string, string>();
  for (const [k, v] of Object.entries(values)) {
    if (typeof v === "boolean") {
      if (v) m.set(k, "on");
    } else m.set(k, v);
  }
  for (const [k, v] of Object.entries(overrides)) {
    if (v === null) m.delete(k);
    else m.set(k, v);
  }
  return { get: (n: string) => (m.has(n) ? m.get(n)! : null) };
}

const EFFECTIVE = { petitionEnabled: true, onlineEnabled: true, pdfEnabled: false };

for (const slug of ["example", "testlodge"]) {
  describe(`site settings round trip (${slug})`, () => {
    const tenant = loadTenant(slug);
    const lodge = lodgeFrom(tenant);
    for (const sec of SETTINGS_SECTIONS) {
      it(`saving ${sec.id} unchanged is a no-op`, () => {
        const vals = currentValues(sec.id, tenant, lodge, EFFECTIVE);
        const out = applySettings(sec.id, tenant, lodge, formOf(vals), EFFECTIVE);
        assert.deepEqual(out.changed, []);
        assert.deepEqual(out.lodge, {});
        assert.equal(JSON.stringify(out.tenant), JSON.stringify(tenant));
      });
    }
  });
}

describe("site settings edits", () => {
  const tenant = loadTenant("testlodge");
  const lodge = lodgeFrom(tenant);

  it("writes a PO box to tenant and DB", () => {
    const vals = currentValues("contact", tenant, lodge);
    const out = applySettings("contact", tenant, lodge, formOf(vals, {
      mailingStreet: "PO Box 100",
      mailingZip: "50000-0001",
    }));
    assert.equal(out.tenant.mailing.street, "PO Box 100");
    assert.equal(out.tenant.mailing.zip, "50000-0001");
    assert.equal(out.lodge.mailingStreet, "PO Box 100");
    assert.equal(out.lodge.mailingZip, "50000-0001");
  });

  it("writes venueNote and clears it to null in the DB", () => {
    const vals = currentValues("meetings", tenant, lodge);
    const set = applySettings("meetings", tenant, lodge, formOf(vals, { venueNote: "Park in the back, enter in the back." }));
    assert.equal(set.tenant.address.venueNote, "Park in the back, enter in the back.");
    assert.equal(set.lodge.venueNote, "Park in the back, enter in the back.");
    const cleared = applySettings("meetings", tenant, lodge, formOf(vals, { venueNote: "" }));
    assert.equal(cleared.lodge.venueNote, null);
  });

  it("rejects bad input", () => {
    const c = currentValues("contact", tenant, lodge);
    assert.throws(() => applySettings("contact", tenant, lodge, formOf(c, { mailingZip: "5026" })), SettingsError);
    assert.throws(() => applySettings("contact", tenant, lodge, formOf(c, { email: "not-an-email" })), SettingsError);
    assert.throws(() => applySettings("contact", tenant, lodge, formOf(c, { phone: "12" })), SettingsError);
    assert.throws(() => applySettings("contact", tenant, lodge, formOf(c, { mailingState: "Iowa" })), SettingsError);
    const s = currentValues("social", tenant, lodge);
    assert.throws(() => applySettings("social", tenant, lodge, formOf(s, { facebookUrl: "http://www.facebook.com/x" })), SettingsError);
    assert.throws(() => applySettings("social", tenant, lodge, formOf(s, { facebookUrl: "https://evil.example/x" })), SettingsError);
    const a = currentValues("appearance", tenant, lodge);
    assert.throws(() => applySettings("appearance", tenant, lodge, formOf(a, { primary: "red" })), SettingsError);
    assert.throws(() => applySettings("appearance", tenant, lodge, formOf(a, { titleTemplate: "No placeholder" })), SettingsError);
    const h = currentValues("home", tenant, lodge);
    assert.throws(() => applySettings("home", tenant, lodge, formOf(h, { heroImage: "https://evil.example/a.jpg" })), SettingsError);
    const i = currentValues("identity", tenant, lodge);
    assert.throws(() => applySettings("identity", tenant, lodge, formOf(i, { name: "" })), SettingsError);
    assert.throws(() => applySettings("identity", tenant, lodge, formOf(i, { timezone: "Mars/Base" })), SettingsError);
  });

  it("blank copy falls back to automatic; explicit empty Facebook link text is preserved", () => {
    const t2 = JSON.parse(JSON.stringify(tenant)) as TenantConfig;
    t2.publicCopy = { ...(t2.publicCopy ?? {}), facebookUrl: "https://www.facebook.com/x/", facebookLinkText: "" };
    const vals = currentValues("social", t2, lodge);
    assert.equal(vals.hideFacebookLink, true);
    const same = applySettings("social", t2, lodge, formOf(vals));
    assert.deepEqual(same.changed, []);
    const shown = applySettings("social", t2, lodge, formOf(vals, { hideFacebookLink: null }));
    assert.equal("facebookLinkText" in (shown.tenant.publicCopy ?? {}), false);
    const h = currentValues("home", tenant, lodge);
    const out = applySettings("home", tenant, lodge, formOf(h, { heroBadge: "" }));
    assert.equal("heroBadge" in (out.tenant.publicCopy ?? {}), false);
  });

  it("DB values win for the prefill and a no-op save leaves tenant notes alone", () => {
    const drift = { ...lodge, meetingNotes: "Shorter DB note" };
    const vals = currentValues("meetings", tenant, drift);
    assert.equal(vals.meetingNotes, "Shorter DB note");
    const out = applySettings("meetings", tenant, drift, formOf(vals));
    assert.deepEqual(out.changed, []);
  });

  it("petition fee in dollars round-trips to cents", () => {
    const vals = currentValues("join", tenant, lodge, EFFECTIVE);
    const out = applySettings("join", tenant, lodge, formOf(vals, { defaultFeeDollars: "100" }), EFFECTIVE);
    assert.equal(out.tenant.petition?.defaultFeeCents, 10000);
  });
});
