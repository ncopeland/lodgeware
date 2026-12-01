import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decryptMailSecret, encryptMailSecret } from "../src/lib/mail-secret.ts";
import {
  applyMailForm,
  defaultFromAddress,
  emptyStoredMail,
  fromAddressError,
  mailKillReason,
  mailSettingsView,
  officerEmail,
  resolveMailDelivery,
} from "../src/lib/mail-settings.ts";
import { canManageSiteSettings } from "../src/lib/roles.ts";

const SECRET = "mail-settings-test-secret";

describe("mail stays as the host left it", () => {
  it("keeps a configured lodge on its env sender, recipients, and SMTP", () => {
    const plan = resolveMailDelivery({
      env: {
        SMTP_HOST: "smtp.lodge.test",
        SMTP_PORT: "587",
        CONTACT_TO: "secretary@lodge.test",
        CONTACT_FROM: "noreply@lodge.test",
      },
      stored: {
        ...emptyStoredMail(),
        fromAddress: "other@evil.test",
        contactExtra: ["intruder@evil.test"],
        transport: "sendmail",
      },
      siteHost: "lodge.test",
      tenantEmail: "hall@lodge.test",
      fromNameFallback: "Lodge Website",
      officers: [{ office: "S", email: "seat@lodge.test" }],
      sendmailAvailable: true,
    });
    assert.equal(plan.killed, false);
    assert.equal(plan.fromAddress, "noreply@lodge.test");
    assert.equal(plan.fromLocked, true);
    assert.deepEqual(plan.contactTo, ["secretary@lodge.test"]);
    assert.deepEqual(plan.petitionTo, ["secretary@lodge.test"]);
    assert.equal(plan.recipientsLocked, true);
    assert.equal(plan.transport, "smtp");
    assert.equal(plan.transportLocked, true);
    assert.equal(plan.smtpHost, "smtp.lodge.test");
  });

  it("does not turn mail off for a lodge that has not set a kill switch", () => {
    assert.equal(mailKillReason({}), null);
    assert.equal(mailKillReason({ SMTP_HOST: "smtp.lodge.test" }), null);
  });
});

describe("the host kill switch", () => {
  it("keeps demo mail off unless the host enables it", () => {
    assert.equal(mailKillReason({ DEMO_AUTO_LOGIN: "1" }), "demo");
    assert.equal(mailKillReason({ DEMO_MODE: "1", MAIL_ENABLED: "1" }), null);
    assert.equal(mailKillReason({ MAIL_DISABLED: "1", MAIL_ENABLED: "1" }), "host");
    assert.equal(mailKillReason({ DEMO_AUTO_LOGIN: "1", MAIL_DISABLED: "1" }), "host");
  });
});

describe("sender address", () => {
  it("defaults to noreply at the site host and rejects other domains", () => {
    assert.equal(defaultFromAddress("examplelodge.org"), "noreply@examplelodge.org");
    assert.equal(defaultFromAddress("localhost"), "noreply@localhost");
    assert.equal(fromAddressError("secretary@lodge.test", ["lodge.test"]), null);
    assert.match(fromAddressError("secretary@gmail.com", ["lodge.test"]) || "", /lodge\.test/);
    assert.equal(fromAddressError("", ["lodge.test"]), null);
  });

  it("uses the host allow-list when MAIL_ALLOWED_FROM_DOMAINS is set", () => {
    const saved = applyMailForm({
      previous: emptyStoredMail(),
      env: { MAIL_ALLOWED_FROM_DOMAINS: "lodge.test, officers.lodge.test" },
      siteHost: "example.test",
      appSecret: SECRET,
      encrypt: encryptMailSecret,
      form: { fromAddress: "noreply@officers.lodge.test" },
    });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    assert.equal(saved.stored.fromAddress, "noreply@officers.lodge.test");
    const rejected = applyMailForm({
      previous: emptyStoredMail(),
      env: { MAIL_ALLOWED_FROM_DOMAINS: "lodge.test" },
      siteHost: "example.test",
      appSecret: SECRET,
      encrypt: encryptMailSecret,
      form: { fromAddress: "noreply@example.test" },
    });
    assert.equal(rejected.ok, false);
  });
});

describe("SMTP password", () => {
  it("is write-only and encrypted with the app secret", () => {
    const saved = applyMailForm({
      previous: emptyStoredMail(),
      env: {},
      siteHost: "lodge.test",
      appSecret: SECRET,
      encrypt: encryptMailSecret,
      form: { transport: "smtp", smtpHost: "smtp.lodge.test", smtpPassword: "super-secret" },
    });
    assert.equal(saved.ok, true);
    if (!saved.ok) return;
    assert.equal(saved.stored.smtpPassCipher.includes("super-secret"), false);
    assert.equal(decryptMailSecret(saved.stored.smtpPassCipher, SECRET), "super-secret");
    const view = mailSettingsView(saved.stored, {}, "lodge.test");
    assert.equal(view.smtpPasswordSet, true);
    assert.equal(JSON.stringify(view).includes("super-secret"), false);
    assert.equal(JSON.stringify(view).includes(saved.stored.smtpPassCipher), false);
    const kept = applyMailForm({
      previous: saved.stored,
      env: {},
      siteHost: "lodge.test",
      appSecret: SECRET,
      encrypt: encryptMailSecret,
      form: { smtpPassword: "" },
    });
    assert.equal(kept.ok, true);
    if (!kept.ok) return;
    assert.equal(kept.stored.smtpPassCipher, saved.stored.smtpPassCipher);
  });
});

describe("recipients and the shared sender", () => {
  it("uses Secretary and WM seats plus a custom address", () => {
    const officers = [
      { office: "WM", email: "master@lodge.test" },
      { office: "S", email: "secretary@lodge.test" },
      { office: "SW", email: "warden@lodge.test" },
    ];
    assert.equal(officerEmail(officers, "secretary"), "secretary@lodge.test");
    const stored = {
      ...emptyStoredMail(),
      fromName: "Lodge mail",
      fromAddress: "noreply@lodge.test",
      replyTo: "secretary@lodge.test",
      contactRoles: ["secretary"] as const,
      petitionRoles: ["wm"] as const,
      petitionExtra: ["petitions@lodge.test"],
    };
    const plan = resolveMailDelivery({
      env: {},
      stored: { ...stored, contactRoles: ["secretary"], petitionRoles: ["wm"] },
      siteHost: "lodge.test",
      tenantEmail: "fallback@lodge.test",
      fromNameFallback: "Fallback Website",
      officers,
      sendmailAvailable: false,
      smtpPass: "",
    });
    assert.equal(plan.fromName, "Lodge mail");
    assert.equal(plan.fromAddress, "noreply@lodge.test");
    assert.equal(plan.replyTo, "secretary@lodge.test");
    assert.deepEqual(plan.contactTo, ["secretary@lodge.test"]);
    assert.deepEqual(plan.petitionTo, ["master@lodge.test", "petitions@lodge.test"]);
    assert.equal(canManageSiteSettings("secretary"), true);
    assert.equal(canManageSiteSettings("wm"), true);
    assert.equal(canManageSiteSettings("admin"), true);
    assert.equal(canManageSiteSettings("treasurer"), false);
  });
});
