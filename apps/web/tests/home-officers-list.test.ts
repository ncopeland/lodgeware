import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { applySettings, currentValues, type LodgeSettingsRow } from "../src/lib/site-settings";
import { isHomeOfficersListVisible, type TenantConfig } from "../src/lib/tenant";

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

describe("home-page officers list setting", () => {
  it("is visible unless homeOfficersList is explicitly false", () => {
    const t = loadTenant("testlodge");
    assert.equal(isHomeOfficersListVisible(undefined), true);
    assert.equal(isHomeOfficersListVisible(t), true);
    assert.equal(isHomeOfficersListVisible({ ...t, homeOfficersList: true }), true);
    assert.equal(isHomeOfficersListVisible({ ...t, homeOfficersList: false }), false);
  });

  it("unchecking writes false; checking again removes the field", () => {
    const t = loadTenant("testlodge");
    const lodge = lodgeFrom(t);
    const vals = currentValues("home", t, lodge);
    assert.equal(vals.homeOfficersList, true);
    const form = new Map<string, unknown>(Object.entries(vals));
    form.set("homeOfficersList", false);
    const off = applySettings("home", t, lodge, form);
    assert.equal(off.tenant.homeOfficersList, false);
    const formOn = new Map<string, unknown>(Object.entries(currentValues("home", off.tenant, lodge)));
    formOn.set("homeOfficersList", "on");
    const on = applySettings("home", off.tenant, lodge, formOn);
    assert.equal(on.tenant.homeOfficersList, undefined);
  });

  it("submitting the home form unchanged does not add the field", () => {
    const t = loadTenant("testlodge");
    const lodge = lodgeFrom(t);
    const vals = currentValues("home", t, lodge);
    const next = applySettings("home", t, lodge, new Map(Object.entries(vals)));
    assert.equal("homeOfficersList" in next.tenant, false);
    assert.deepEqual(next.changed, []);
  });
});
