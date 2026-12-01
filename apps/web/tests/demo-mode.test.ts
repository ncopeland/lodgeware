import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { decode } from "next-auth/jwt";
import {
  DEMO_BANNER_TEXT,
  DEMO_SECRETARY_EMAIL,
  demoAccountPasswordLoginAllowed,
  demoAutoLoginEnabled,
  demoHidesPath,
  demoOutboundDisabled,
  demoSessionMayOpen,
  demoSisecToolAllowed,
  outboundAllowed,
  webPushResult,
  zammadTicketResult,
} from "../src/lib/demo-mode.ts";
import { handoffAfterDemoGate } from "../src/lib/demo-gate-reference.ts";
import { checkAndRecord, DEMO_SISEC_DAILY_MESSAGE, DEMO_SISEC_SESSION_MESSAGE } from "../src/lib/sisec-demo-caps.ts";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";

const saved = {
  DEMO_AUTO_LOGIN: process.env.DEMO_AUTO_LOGIN,
  DEMO_MODE: process.env.DEMO_MODE,
  DEMO_NIGHTLY_RESET: process.env.DEMO_NIGHTLY_RESET,
  NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET,
  NEXTAUTH_URL: process.env.NEXTAUTH_URL,
  TENANT_SLUG: process.env.TENANT_SLUG,
  UPLOAD_DIR: process.env.UPLOAD_DIR,
  DATABASE_URL: process.env.DATABASE_URL,
};

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("demo auto sign-in stays off until the lodge asks for it", () => {
  it("does nothing when the flags are unset", async () => {
    delete process.env.DEMO_AUTO_LOGIN;
    delete process.env.DEMO_MODE;
    assert.equal(demoAutoLoginEnabled(process.env), false);
    assert.equal(demoOutboundDisabled({}), false);
    const signed = await handoffAfterDemoGate(new Request("http://lodge.example/api/demo-login"));
    assert.equal(signed, null);
  });

  it("treats DEMO_MODE and DEMO_AUTO_LOGIN as the same switch", () => {
    assert.equal(demoAutoLoginEnabled({ DEMO_MODE: "1" }), true);
    assert.equal(demoAutoLoginEnabled({ DEMO_AUTO_LOGIN: "yes" }), true);
    assert.equal(outboundAllowed("email", { DEMO_AUTO_LOGIN: "1" }), false);
    assert.equal(outboundAllowed("stripe", {}), true);
    assert.equal(zammadTicketResult({ DEMO_MODE: "1", ZAMMAD_URL: "https://help.example" }).reason, "demo");
    assert.equal(webPushResult({}).reason, "unconfigured");
  });
});

describe("the shared Demo Secretary cannot open member records", () => {
  const hidden = [
    "/portal/roster",
    "/portal/dues",
    "/portal/minutes",
    "/portal/pipeline",
    "/portal/chat",
    "/portal/officers",
    "/portal/ledger",
    "/portal/ledger/import",
    "/api/portal/ledger",
    "/api/portal/ledger/entries",
    "/portal/correspondence",
    "/portal/correspondence/1",
    "/api/portal/mail",
    "/api/portal/mail/send",
    "/portal/mail",
    "/portal/past-masters",
    "/portal/past-masters/edit",
    "/api/portal/past-masters",
    "/api/portal/export",
    "/api/portal/minutes/1",
    "/api/portal/chat",
    "/api/portal/roster",
  ];

  it("blocks those pages and APIs and leaves the public website editable", () => {
    for (const path of hidden) {
      assert.equal(demoSessionMayOpen(DEMO_SECRETARY_EMAIL, path), false, path);
      assert.equal(demoHidesPath(path), true, path);
    }
    for (const path of ["/portal/site", "/portal/site/builder", "/portal/sisec", "/portal", "/"]) {
      assert.equal(demoSessionMayOpen(DEMO_SECRETARY_EMAIL, path), true, path);
    }
    assert.equal(demoSessionMayOpen("secretary@example.com", "/portal/ledger"), true);
    assert.equal(demoSessionMayOpen("secretary@example.com", "/portal/mail"), true);
  });

  it("has no password login", () => {
    assert.equal(demoAccountPasswordLoginAllowed(DEMO_SECRETARY_EMAIL), false);
    assert.equal(demoAccountPasswordLoginAllowed("secretary@example.com"), true);
  });
});

describe("SISec tools that touch member records stay closed", () => {
  it("refuses ledger import, helpdesk, mail, and member tools", () => {
    for (const name of [
      "import_ledger",
      "ledger_import",
      "create_zammad_ticket",
      "helpdesk_reply",
      "send_mail",
      "send_email",
      "list_roster",
      "read_member_pii",
      "export_members",
      "list_past_masters",
    ]) {
      assert.equal(demoSisecToolAllowed(DEMO_SECRETARY_EMAIL, name), false, name);
    }
    for (const name of ["list_pages", "get_page", "propose_page_update", "list_gallery", "propose_event_text"]) {
      assert.equal(demoSisecToolAllowed(DEMO_SECRETARY_EMAIL, name), true, name);
    }
    assert.equal(demoSisecToolAllowed("secretary@example.com", "import_ledger"), true);
  });
});

describe("SISec caps", () => {
  it("stops at the session request cap and does not count other officers", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lw-demo-cap-"));
    process.env.UPLOAD_DIR = dir;
    process.env.DEMO_AUTO_LOGIN = "1";
    process.env.DEMO_SISEC_SESSION_REQUESTS = "2";
    process.env.DEMO_SISEC_SESSION_TOKENS = "24000";
    process.env.DEMO_SISEC_DAILY_REQUESTS = "40";
    process.env.DEMO_SISEC_DAILY_TOKENS = "80000";
    process.env.DEMO_SISEC_RESERVE_TOKENS = "1";
    const request = new Request("http://lodge.example/api/portal/sisec/chat");
    const base = {
      request,
      lodgeId: "lodge-1",
      userId: "user-1",
      email: DEMO_SECRETARY_EMAIL,
      prompt: "hello",
      env: process.env,
    };
    assert.equal((await checkAndRecord(base)).ok, true);
    assert.equal((await checkAndRecord(base)).ok, true);
    const blocked = await checkAndRecord(base);
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.message, DEMO_SISEC_SESSION_MESSAGE);
    const officer = await checkAndRecord({ ...base, email: "secretary@example.com" });
    assert.equal(officer.ok, true);
    process.env.DEMO_SISEC_SESSION_REQUESTS = "20";
    process.env.DEMO_SISEC_DAILY_REQUESTS = "1";
    const daily = await checkAndRecord({
      ...base,
      userId: "user-2",
      env: process.env,
    });
    assert.equal(daily.ok, false);
    if (!daily.ok) assert.equal(daily.message, DEMO_SISEC_DAILY_MESSAGE);
    await rm(dir, { recursive: true, force: true });
  });
});

describe("a gate can hand off to the Demo Secretary", () => {
  it("returns a session cookie and stores no password", async () => {
    await withTempPrisma(async (prisma, _dir, dbUrl) => {
      const lodge = await prisma.lodge.create({ data: lodgeSeed("example", "Example Lodge") });
      process.env.DATABASE_URL = dbUrl;
      process.env.TENANT_SLUG = "example";
      process.env.DEMO_AUTO_LOGIN = "1";
      process.env.DEMO_MODE = "";
      process.env.NEXTAUTH_URL = "http://lodge.example";
      process.env.NEXTAUTH_SECRET = "unit-test-demo-secret-not-for-production";
      const globalForPrisma = globalThis as unknown as { prisma?: unknown };
      delete globalForPrisma.prisma;
      const signed = await handoffAfterDemoGate(new Request("http://lodge.example/after-gate"));
      assert.ok(signed);
      const cookie = signed.headers.get("set-cookie") || "";
      assert.match(cookie, /next-auth\.session-token=/);
      assert.equal(cookie.toLowerCase().includes("password"), false);
      const token = cookie.split(";")[0].slice("next-auth.session-token=".length);
      const payload = await decode({ token, secret: process.env.NEXTAUTH_SECRET });
      assert.equal(payload?.email, DEMO_SECRETARY_EMAIL);
      assert.equal(payload?.role, "secretary");
      assert.equal(typeof payload?.demoSession, "string");
      const { prisma: appPrisma } = await import("../src/lib/db.ts");
      const user = await appPrisma.user.findUnique({
        where: { lodgeId_email: { lodgeId: lodge.id, email: DEMO_SECRETARY_EMAIL } },
      });
      assert.equal(user?.passwordHash, null);
      assert.equal(user?.role, "secretary");
      assert.equal(DEMO_BANNER_TEXT, "Demo mode, signed in as Demo Secretary");
    });
  });
});
