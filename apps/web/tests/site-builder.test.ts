import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { NextRequest } from "next/server";
import { middleware } from "../src/middleware.ts";
import { isMembersPagePath } from "../src/lib/members-auth-gate.ts";
import {
  BUILDER_HOME_REGIONS,
  BUILDER_ROBOTS,
  BuilderAccessError,
  SITE_BUILDER_PATH,
  SITE_EDITOR_PATH,
  builderRequiresMemberSession,
  builderReturnBase,
  canEditBuilderRegion,
  canOpenSiteBuilder,
  customPageQuery,
  formGetter,
  homeFormFields,
  homeLeadText,
  homeShowsOfficers,
  homeShowsSince,
  isSafePublicImagePath,
  isSiteBuilderPath,
  officerPreview,
  openPreviewEdit,
  parseBuilderPage,
  prepareBuilderSave,
  publicContactLines,
  publicHomeFacts,
  publicOfficerRows,
  publishedPreview,
  readHomeValues,
  safeHttpUrl,
  updatePreviewDraft,
} from "../src/lib/site-builder.ts";
import {
  SECTION_FIELDS,
  SETTINGS_SECTIONS,
  applySettings,
  currentValues,
  type LodgeSettingsRow,
  type SettingsValues,
} from "../src/lib/site-settings.ts";
import type { TenantConfig } from "../src/lib/tenant.ts";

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
const LINE_WITHOUT_SETTINGS = ["officer", "sw", "jw", "treasurer", "sd", "jd"] as const;
const SETTINGS_ROLES = ["wm", "secretary", "admin"] as const;

describe("non-officer cannot use the builder", () => {
  for (const role of [null, undefined, "", "member", "guest"]) {
    it(`refuses ${role === "" ? "blank" : String(role)}`, () => {
      assert.equal(canOpenSiteBuilder(role), false);
      assert.equal(canEditBuilderRegion(role, "history"), false);
      assert.equal(canEditBuilderRegion(role, "home.lead"), false);
      const edit = openPreviewEdit({ title: "History", body: "Saved" });
      assert.throws(
        () => prepareBuilderSave(role, "history", edit, true),
        BuilderAccessError,
      );
    });
  }

  it("keeps the preview behind the members session and off the public site", () => {
    assert.equal(isSiteBuilderPath("/portal/site/builder"), true);
    assert.equal(isSiteBuilderPath("/portal/site/builder/"), true);
    assert.equal(isSiteBuilderPath("/portal/site"), false);
    assert.equal(isSiteBuilderPath("/history"), false);
    assert.equal(builderRequiresMemberSession(), true);
    assert.equal(isMembersPagePath(SITE_BUILDER_PATH), true);
    assert.equal(BUILDER_ROBOTS, "noindex, nofollow");
    const page = readFileSync(
      path.join(__dirname, "..", "src", "app", "portal", "site", "builder", "page.tsx"),
      "utf8",
    );
    assert.match(page, /getOfficerOrNull/);
    assert.match(page, /canOpenSiteBuilder/);
    assert.match(page, /notFound/);
    assert.match(page, /index: false/);
    assert.match(page, /follow: false/);
    const src = readFileSync(path.join(__dirname, "..", "src", "lib", "site-builder.ts"), "utf8");
    assert.equal(src.includes("prisma"), false);
    assert.equal(src.includes("from \"fs\""), false);
    assert.equal(src.includes("writeTenantAtomic"), false);
  });
});

describe("officer without settings rights cannot change settings-only fields", () => {
  for (const role of LINE_WITHOUT_SETTINGS) {
    it(`${role} can edit pages and not home copy`, () => {
      assert.equal(canOpenSiteBuilder(role), true);
      for (const region of BUILDER_HOME_REGIONS) {
        assert.equal(canEditBuilderRegion(role, region.id), false);
        const edit = openPreviewEdit({ heroLead: "Saved" });
        assert.throws(() => prepareBuilderSave(role, region.id, edit, true), (err: unknown) => {
          assert.ok(err instanceof BuilderAccessError);
          assert.match(err.message, /Worshipful Master/);
          return true;
        });
      }
      assert.equal(canEditBuilderRegion(role, "history"), true);
      assert.equal(canEditBuilderRegion(role, "what-is-masonry"), true);
      assert.equal(canEditBuilderRegion(role, "custom:hall-rental"), true);
      assert.equal(canEditBuilderRegion(role, "custom:../secret"), false);
    });
  }

  for (const role of SETTINGS_ROLES) {
    it(`${role} can edit home copy and pages`, () => {
      for (const region of BUILDER_HOME_REGIONS) {
        assert.equal(canEditBuilderRegion(role, region.id), true);
      }
      assert.equal(canEditBuilderRegion(role, "history"), true);
      const actions = readFileSync(
        path.join(__dirname, "..", "src", "lib", "site-settings-actions.ts"),
        "utf8",
      );
      assert.match(actions, /canManageSiteSettings/);
    });
  }
});

describe("a preview edit does not publish until save", () => {
  it("keeps the saved home page until the officer confirms, then the existing save can apply it", () => {
    const tenant = loadTenant("example");
    const lodge = lodgeFrom(tenant);
    const saved = readHomeValues(currentValues("home", tenant, lodge));
    const before = JSON.stringify(tenant);
    let edit = openPreviewEdit(saved);
    edit = updatePreviewDraft(edit, { ...saved, heroLead: "Draft lead that must not go live" });
    assert.equal(edit.published, false);
    assert.equal(publishedPreview(edit).heroLead, saved.heroLead);
    assert.equal(officerPreview(edit).heroLead, "Draft lead that must not go live");
    assert.equal(prepareBuilderSave("secretary", "home.lead", edit, false), null);
    assert.equal(JSON.stringify(tenant), before);
    assert.equal(edit.published, false);
    const payload = prepareBuilderSave("secretary", "home.lead", edit, true);
    if (!payload) throw new Error("confirmed save did not return the draft");
    assert.equal(payload.heroLead, "Draft lead that must not go live");
    assert.equal(edit.published, false);
    assert.equal(JSON.stringify(tenant), before);
    assert.equal(saved.heroLead, publishedPreview(edit).heroLead);
    const out = applySettings("home", tenant, lodge, formGetter(homeFormFields(payload)));
    assert.equal(out.tenant.publicCopy?.heroLead, "Draft lead that must not go live");
    assert.equal(JSON.stringify(tenant), before);
  });

  it("keeps a page draft off the saved page until confirm", () => {
    const saved = { title: "History", body: "Saved body" };
    const edit = updatePreviewDraft(openPreviewEdit(saved), { title: "History", body: "Draft body" });
    assert.equal(prepareBuilderSave("officer", "history", edit, false), null);
    assert.equal(saved.body, "Saved body");
    assert.equal(publishedPreview(edit).body, "Saved body");
    assert.equal(officerPreview(edit).body, "Draft body");
    const payload = prepareBuilderSave("treasurer", "history", edit, true);
    assert.equal(payload?.body, "Draft body");
    assert.equal(saved.body, "Saved body");
    assert.equal(edit.published, false);
    assert.throws(() => prepareBuilderSave("treasurer", "home.lead", edit, true), BuilderAccessError);
  });
});

describe("existing site settings saves still work", () => {
  for (const slug of ["example", "testlodge"]) {
    const tenant = loadTenant(slug);
    const lodge = lodgeFrom(tenant);
    for (const sec of SETTINGS_SECTIONS) {
      it(`saving ${slug} ${sec.id} unchanged is still a no-op`, () => {
        const vals = currentValues(sec.id, tenant, lodge, EFFECTIVE);
        const out = applySettings(sec.id, tenant, lodge, formOf(vals), EFFECTIVE);
        assert.deepEqual(out.changed, []);
        assert.deepEqual(out.lodge, {});
        assert.equal(JSON.stringify(out.tenant), JSON.stringify(tenant));
      });
    }

    it(`builder home form for ${slug} matches an unchanged settings save`, () => {
      const vals = currentValues("home", tenant, lodge);
      const home = readHomeValues(vals);
      const out = applySettings("home", tenant, lodge, formGetter(homeFormFields(home)));
      assert.deepEqual(out.changed, []);
      assert.equal(JSON.stringify(out.tenant), JSON.stringify(tenant));
    });
  }

  it("still writes a home copy change through applySettings", () => {
    const tenant = loadTenant("testlodge");
    const lodge = lodgeFrom(tenant);
    const home = readHomeValues(currentValues("home", tenant, lodge));
    const out = applySettings(
      "home",
      tenant,
      lodge,
      formGetter(homeFormFields({ ...home, sinceTitle: "Since 1901", sinceBody: "A sample sentence." })),
    );
    assert.equal(out.tenant.publicCopy?.sinceTitle, "Since 1901");
    assert.equal(out.tenant.publicCopy?.sinceBody, "A sample sentence.");
    assert.ok(out.changed.length > 0);
  });
});

describe("builder preview stays on the public fields", () => {
  it("covers every home settings field and drops private officer and meeting notes", () => {
    const covered = new Set(BUILDER_HOME_REGIONS.flatMap((region) => region.fields));
    for (const field of SECTION_FIELDS.home) assert.ok(covered.has(field.name), field.name);
    assert.ok(covered.has("officersPublic"));
    assert.ok(covered.has("pastMastersPublic"));
    assert.ok(covered.has("heroImage"));
    const lines = publicOfficerRows([
      {
        id: "seat-1",
        title: "Secretary",
        holderName: "Brother Sample",
        holderEmail: "secretary@example.com",
        handoffNotes: "Private handoff",
        phone: "555-0100",
      },
      { id: "empty", title: "Tyler", holderName: "  " },
    ]);
    assert.deepEqual(lines, [{ id: "seat-1", title: "Secretary", holderName: "Brother Sample" }]);
    assert.equal(JSON.stringify(lines).includes("secretary@example.com"), false);
    assert.equal(JSON.stringify(lines).includes("Private handoff"), false);
    const hidden = publicContactLines(false, "555-010-0001", "secretary@example.com");
    assert.deepEqual(hidden, { phone: "", email: "" });
    const facts = publicHomeFacts({
      statedMeeting: "Second Thursday",
      meetingTime: "7:00 PM",
      street: "100 Sample Street",
      zip: "50000",
      venueNote: "Park in the back",
      meetingNotes: "Portal-only dinner plans",
      handoffNotes: "Do not publish",
    });
    assert.equal(facts.statedMeeting, "Second Thursday");
    assert.equal(JSON.stringify(facts).includes("Portal-only"), false);
    assert.equal(JSON.stringify(facts).includes("Do not publish"), false);
  });

  it("previews a draft lead without treating a blank lead as the automatic sentence until displayed", () => {
    assert.equal(homeLeadText("  Custom lead  ", "Automatic"), "Custom lead");
    assert.equal(homeLeadText("  ", "Automatic sentence"), "Automatic sentence");
    assert.equal(homeShowsSince({ sinceTitle: "Since 1901", sinceBody: "Text" }), true);
    assert.equal(homeShowsSince({ sinceTitle: "Since 1901", sinceBody: " " }), false);
    assert.equal(homeShowsOfficers({ homeOfficersList: true, heroOfficersTitle: "2026 Officers" }, 2), true);
    assert.equal(homeShowsOfficers({ homeOfficersList: false, heroOfficersTitle: "2026 Officers" }, 2), false);
    assert.equal(isSafePublicImagePath("/api/media/gallery/photo.jpg"), true);
    assert.equal(isSafePublicImagePath("https://evil.example/a.jpg"), false);
    assert.equal(isSafePublicImagePath("//evil.example/a.jpg"), false);
    assert.equal(isSafePublicImagePath("/../secret"), false);
    assert.equal(safeHttpUrl("javascript:alert(1)"), "");
    assert.equal(safeHttpUrl("https://grandlodge.example/path"), "https://grandlodge.example/path");
  });

  it("only returns the builder after a save, never an open redirect", () => {
    assert.equal(builderReturnBase(SITE_BUILDER_PATH), SITE_BUILDER_PATH);
    for (const bad of [
      "https://evil.example/portal/site/builder",
      "//evil.example",
      "/portal/site/builder/../admin",
      "/portal/site/builder?next=https://evil.example",
      " /portal/site/builder",
      "",
      SITE_EDITOR_PATH,
    ]) {
      assert.equal(builderReturnBase(bad), SITE_EDITOR_PATH, bad);
    }
    assert.deepEqual(customPageQuery("page_1"), { page: "custom:page_1" });
    assert.deepEqual(customPageQuery("../x"), { page: "home" });
    assert.equal(parseBuilderPage("history", []), "history");
    assert.equal(parseBuilderPage("custom:missing", ["kept"]), "home");
    assert.equal(parseBuilderPage("custom:kept", ["kept"]), "custom:kept");
  });
});

describe("builder responses are not indexable", () => {
  it("sends noindex for a signed-out request and redirects to login", async () => {
    process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET || "site-builder-test-secret";
    process.env.NEXTAUTH_URL = "https://lodge.example";
    const req = new NextRequest(new URL("/portal/site/builder", "http://localhost:3047"));
    const res = await middleware(req);
    const body = await res.text();
    assert.ok(res.status === 307 || res.status === 308);
    assert.equal(res.headers.get("x-robots-tag"), "noindex, nofollow");
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
    assert.equal(new URL(res.headers.get("location") ?? "").pathname, "/login");
    assert.equal(body.includes("Signed in as"), false);
    assert.equal(body.includes("handoff"), false);
  });
});
