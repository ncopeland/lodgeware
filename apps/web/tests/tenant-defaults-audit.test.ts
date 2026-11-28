import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { resolvePetitionConfig, flattenFields } from "../src/lib/petition";
import { defaultFooterLine, defaultHeaderLine } from "../src/lib/public-copy";
import { getTenantSlug, clearTenantCache } from "../src/lib/tenant";
import { siteOrigin } from "../src/lib/payments/config";
import type { TenantConfig } from "../src/lib/tenant";

const savedEnv = { ...process.env };

afterEach(() => {
  process.env = { ...savedEnv };
  clearTenantCache();
});

describe("tenant defaults audit", () => {
  it("uses lodge-neutral and jurisdiction-neutral petition defaults when unconfigured", () => {
    const cfg = resolvePetitionConfig();
    assert.equal(cfg.pdfEnabled, false);
    assert.equal(cfg.pdfPath, undefined);
    assert.equal(cfg.grandviewSync, false);
    assert.equal(cfg.feeCheckout, false);
    const labels = flattenFields(cfg.form).map((f) => f.label).join("\n");
    assert.doesNotMatch(labels, /Iowa/i);
  });

  it("keeps Iowa Form 8 when preset is iowa-form-8", () => {
    const cfg = resolvePetitionConfig({ preset: "iowa-form-8", pdfEnabled: true });
    assert.equal(cfg.form.id, "iowa-form-8");
    assert.equal(cfg.pdfPath, "/forms/Form-8-Petition-for-Membership.pdf");
  });

  it("does not silently default getTenantSlug() when env is unset", () => {
    delete process.env.TENANT_SLUG;
    delete process.env.TENANT_FILE;
    delete process.env.LODGEWARE_DATA;
    assert.throws(() => getTenantSlug(), /TENANT_SLUG/);
  });

  it("does not fall back to a hardcoded port in siteOrigin()", () => {
    delete process.env.SITE_URL;
    delete process.env.NEXTAUTH_URL;
    delete process.env.AUTH_URL;
    delete process.env.PORT;
    assert.equal(siteOrigin(), "http://127.0.0.1");
    process.env.PORT = "3099";
    assert.equal(siteOrigin(), "http://127.0.0.1:3099");
  });

  it("uses jurisdiction-neutral header/footer fallbacks when publicCopy omits them", () => {
    const sample = {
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
    } satisfies TenantConfig;
    assert.equal(defaultHeaderLine(sample), "Springfield, IL");
    assert.equal(defaultFooterLine(sample), "Sample Lodge No. 42 · Springfield, IL");
  });
});
