import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";
import { readHelpdeskConfig } from "../src/lib/zammad.ts";

const TOKEN = "test-helpdesk-token";
const ALIAS_TOKEN = "alias-helpdesk-token";
const BASE = "https://helpdesk.test";
const DECOY = "other@sample-lodge.example";
const ENV_KEYS = [
  "ZAMMAD_URL",
  "ZAMMAD_BASE_URL",
  "ZAMMAD_ENDPOINT",
  "ZAMMAD_API_TOKEN",
  "ZAMMAD_TOKEN",
  "ZAMMAD_HTTP_TOKEN",
  "ZAMMAD_GROUP",
  "ZAMMAD_ORIGIN_USER_ID",
] as const;

type Call = {
  method: string;
  url: string;
  body: Record<string, unknown> | null;
  headers: Record<string, string>;
};

type FakeUser = { id: number; email: string; login?: string; active?: boolean };

function savedEnv() {
  return new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
}

function restoreEnv(saved: Map<(typeof ENV_KEYS)[number], string | undefined>) {
  for (const key of ENV_KEYS) {
    const value = saved.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function clearHelpdeskEnv() {
  for (const key of ENV_KEYS) delete process.env[key];
}

function headerMap(headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      out[key.toLowerCase()] = value;
    });
    return out;
  }
  if (Array.isArray(headers)) {
    for (const [key, value] of headers) out[key.toLowerCase()] = value;
    return out;
  }
  for (const [key, value] of Object.entries(headers)) out[key.toLowerCase()] = String(value);
  return out;
}

function installFake(opts: {
  users?: FakeUser[];
  me?: { id: number; email: string };
  failCreate?: boolean;
  tokenInError?: string;
}) {
  const calls: Call[] = [];
  const created: Record<string, unknown>[] = [];
  const prev = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method || "GET").toUpperCase();
    const headers = headerMap(init?.headers);
    let body: Record<string, unknown> | null = null;
    if (typeof init?.body === "string" && init.body) body = JSON.parse(init.body) as Record<string, unknown>;
    calls.push({ method, url, body, headers });
    const u = new URL(url);
    const json = (status: number, data: unknown) =>
      new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
    if (u.pathname.endsWith("/api/v1/users/search")) return json(200, opts.users ?? []);
    if (u.pathname.endsWith("/api/v1/users/me")) {
      return opts.me ? json(200, opts.me) : json(404, { error: "no-me" });
    }
    if (u.pathname.endsWith("/api/v1/tickets") && method === "POST") {
      if (opts.failCreate) return json(422, { error: opts.tokenInError || "refused", error_human: "no" });
      created.push(body || {});
      const customerId = body?.customer_id;
      return json(201, { id: 501, number: "10501", title: body?.title, state_id: 1, customer_id: customerId });
    }
    const ticket = u.pathname.match(/\/api\/v1\/tickets\/(\d+)$/);
    if (ticket && method === "GET") {
      return json(200, { id: Number(ticket[1]), number: "10501", state: "new", title: "kept" });
    }
    return json(404, { error: "unexpected" });
  }) as typeof fetch;
  return {
    calls,
    created,
    restore() {
      globalThis.fetch = prev;
    },
  };
}

function installTrap() {
  const prev = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error("network");
  }) as typeof fetch;
  return {
    count: () => calls,
    restore() {
      globalThis.fetch = prev;
    },
  };
}

function posts(calls: Call[]) {
  return calls.filter((call) => call.method === "POST");
}

function assertSafeCalls(calls: Call[], token: string) {
  for (const call of calls) {
    assert.equal(call.url.includes(token), false);
    assert.equal(call.method === "GET" || call.method === "POST", true);
    const path = new URL(call.url).pathname.replace(/\/+$/, "");
    assert.equal(/settings|channels|organizations|emails|ai/i.test(path), false);
    assert.equal(path === "/api/v1/users", false);
    if (call.method === "GET") assert.notEqual(path, "/api/v1/tickets");
    if (call.method === "POST") {
      assert.equal(path, "/api/v1/tickets");
      const article = (call.body?.article || {}) as Record<string, unknown>;
      assert.equal(article.type, "note");
      assert.equal(article.internal, true);
      assert.equal(article.content_type, "text/plain");
      assert.equal(article.sender, "Customer");
      assert.equal("from" in article, false);
      assert.equal("to" in article, false);
      assert.equal("cc" in article, false);
      assert.equal("state" in (call.body || {}), false);
      assert.equal("customer" in (call.body || {}), false);
      assert.equal(JSON.stringify(call.body).includes("guess:"), false);
      assert.equal(JSON.stringify(call.body).includes(token), false);
      assert.equal(call.headers.authorization, `Token token=${token}`);
      assert.equal(call.headers["x-zammad-suppress-notifications"], "true");
    }
  }
}

test("SISec files one helpdesk ticket only after Confirm by WM, Secretary, or admin", async () => {
  const envBefore = savedEnv();
  const fetchBefore = globalThis.fetch;
  clearHelpdeskEnv();
  try {
    process.env.ZAMMAD_URL = `${BASE}/api/v1/`;
    process.env.ZAMMAD_ENDPOINT = "https://other.test";
    process.env.ZAMMAD_API_TOKEN = TOKEN;
    process.env.ZAMMAD_HTTP_TOKEN = ALIAS_TOKEN;
    const preferred = readHelpdeskConfig();
    assert.equal(preferred?.baseUrl, BASE);
    assert.equal(preferred?.token, TOKEN);
    assert.equal(preferred?.group, "Users");
    clearHelpdeskEnv();
    process.env.ZAMMAD_ENDPOINT = BASE;
    process.env.ZAMMAD_HTTP_TOKEN = ALIAS_TOKEN;
    assert.equal(readHelpdeskConfig()?.token, ALIAS_TOKEN);
    clearHelpdeskEnv();
    process.env.ZAMMAD_URL = "https://user:secret@helpdesk.test";
    process.env.ZAMMAD_API_TOKEN = TOKEN;
    assert.throws(() => readHelpdeskConfig(), (error: unknown) => {
      assert.match(String(error), /No ticket was filed/);
      assert.equal(String(error).includes("secret"), false);
      assert.equal(String(error).includes(TOKEN), false);
      return true;
    });
    clearHelpdeskEnv();
    assert.equal(readHelpdeskConfig(), null);

    await withTempPrisma(async (prisma, dir, dbUrl) => {
      const lodge = await prisma.lodge.create({
        data: {
          ...lodgeSeed("sample-lodge-42", "Sample Lodge"),
          number: "42",
          city: "Springfield",
          state: "Illinois",
          moduleAiAssistant: true,
          moduleLedger: false,
        },
      });
      const other = await prisma.lodge.create({ data: lodgeSeed("other-lodge", "Other") });
      async function addUser(email: string, role: string, name: string) {
        return prisma.user.create({
          data: { lodgeId: lodge.id, email, name, role, active: true },
        });
      }
      const wm = await addUser("wm@sample-lodge.example", "wm", "Worshipful Master");
      const secretary = await addUser("secretary@sample-lodge.example", "secretary", "Lodge Secretary");
      const admin = await addUser("admin@sample-lodge.example", "admin", "Lodge Admin");
      const officer = await addUser("officer@sample-lodge.example", "officer", "Line Officer");
      const treasurer = await addUser("treasurer@sample-lodge.example", "treasurer", "Lodge Treasurer");
      const usersBefore = await prisma.user.count();
      const tenantFile = path.join(dir, "tenant.json");
      await writeFile(
        tenantFile,
        JSON.stringify({
          slug: "sample-lodge-42",
          name: "Sample Lodge",
          number: "42",
          jurisdiction: "Grand Lodge of Example",
          city: "Springfield",
          state: "Illinois",
          timezone: "America/Chicago",
          style: "A.F. & A.M.",
          jurisdictionAuto: false,
          modules: { ai_assistant: true, ledger: false },
          meeting: { stated: "Second Monday", time: "7:30 PM" },
          address: { street: "1 Main", city: "Springfield", state: "Illinois", zip: "62701" },
          contact: { phone: "", email: "lodge@example.com" },
          authentikGroups: {},
        }),
      );
      process.env.DATABASE_URL = dbUrl;
      process.env.TENANT_SLUG = "sample-lodge-42";
      process.env.TENANT_FILE = tenantFile;
      process.env.LODGEWARE_DATA = dir;
      clearHelpdeskEnv();

      const sisec = await import("../src/lib/sisec.ts");
      const tenantMod = await import("../src/lib/tenant.ts");
      tenantMod.clearTenantCache();
      const wmCtx = { userId: wm.id, email: wm.email, role: wm.role, lodgeId: lodge.id };
      const secretaryCtx = {
        userId: secretary.id,
        email: secretary.email,
        role: secretary.role,
        lodgeId: lodge.id,
      };
      const adminCtx = { userId: admin.id, email: admin.email, role: admin.role, lodgeId: lodge.id };
      const officerCtx = { userId: officer.id, email: officer.email, role: officer.role, lodgeId: lodge.id };
      const treasurerCtx = {
        userId: treasurer.id,
        email: treasurer.email,
        role: treasurer.role,
        lodgeId: lodge.id,
      };

      const names = sisec.SISEC_TOOLS.map((tool) => tool.function.name);
      assert.equal(names.includes("propose_helpdesk_ticket"), true);
      assert.equal(names.some((name) => /confirm|publish|delete/i.test(name)), false);
      const prompt = sisec.sisecSystemPrompt("Sample Lodge", "42", { ledger: false });
      assert.match(prompt, /propose_helpdesk_ticket/);
      assert.match(prompt, /Do not invent an email address/);
      assert.match(prompt, /cannot change dues, users, roles, passwords, other lodges, the filesystem, or module flags/);
      assert.match(prompt, /Lemur Ledger is off/);
      assert.match(prompt, /Do not invent balances/);
      assert.match(prompt, /message microphone is dictation/);
      const tools = await sisec.sisecToolsFor(wmCtx);
      assert.equal(tools.ledger, false);
      assert.equal(tools.tools.some((tool) => tool.function.name === "propose_helpdesk_ticket"), true);

      const trap = installTrap();
      await assert.rejects(
        () =>
          sisec.executeSisecTool(
            officerCtx,
            "propose_helpdesk_ticket",
            JSON.stringify({
              title: "Portal page",
              body: "The officer portal will not load.",
              area: "portal",
              email: DECOY,
            }),
          ),
        /Worshipful Master, Secretary, or an admin/,
      );
      assert.equal(trap.count(), 0);
      assert.equal(await prisma.sisecPendingChange.count({ where: { userId: officer.id } }), 0);
      await assert.rejects(
        () => sisec.proposeHelpdeskTicket(wmCtx, { title: "Nope", body: "Dues", area: "dues" }),
        /public website, the officer portal, or LodgeWare hosting/,
      );
      assert.equal(trap.count(), 0);

      const messy = await sisec.proposeHelpdeskTicket(wmCtx, {
        title: "<script>alert(1)</script>",
        body: "The public site needs a text fix.",
        area: "public_site",
      });
      assert.equal(messy.previewHtml?.includes("<script>"), false);
      assert.match(messy.previewHtml || "", /&lt;script&gt;/);
      await sisec.cancelPending(wmCtx, messy.id);
      assert.equal(trap.count(), 0);
      assert.equal((await prisma.sisecPendingChange.findUnique({ where: { id: messy.id } }))?.status, "cancelled");

      const staged = await sisec.executeSisecTool(
        wmCtx,
        "propose_helpdesk_ticket",
        JSON.stringify({
          title: "Home page still lists the old meeting night",
          body: "The public site shows Thursday. The lodge meets on the second Monday.",
          area: "public_site",
          email: DECOY,
        }),
      );
      assert.equal(staged.status, "pending");
      assert.match(staged.summary, /not connected/i);
      assert.match(staged.previewHtml || "", /Home page still lists the old meeting night/);
      assert.match(staged.previewHtml || "", /second Monday/);
      assert.match(staged.previewHtml || "", /Sample Lodge No\. 42/);
      assert.match(staged.previewHtml || "", /Springfield, Illinois/);
      assert.match(staged.previewHtml || "", /wm@sample-lodge\.example/);
      assert.match(staged.previewHtml || "", /Worshipful Master/);
      assert.match(staged.previewHtml || "", /Nothing is filed until you confirm/);
      assert.equal((staged.previewHtml || "").includes(DECOY), false);
      assert.equal(String(staged.after.forWhom).includes(DECOY), false);
      assert.equal(trap.count(), 0);
      await assert.rejects(() => sisec.confirmPending(wmCtx, staged.id), /not connected/);
      assert.equal(trap.count(), 0);
      assert.equal((await prisma.sisecPendingChange.findUnique({ where: { id: staged.id } }))?.status, "pending");
      process.env.ZAMMAD_API_TOKEN = TOKEN;
      await assert.rejects(() => sisec.confirmPending(wmCtx, staged.id), /not connected/);
      assert.equal(trap.count(), 0);
      delete process.env.ZAMMAD_API_TOKEN;
      process.env.ZAMMAD_URL = "file:///tmp/zammad";
      process.env.ZAMMAD_API_TOKEN = TOKEN;
      await assert.rejects(() => sisec.confirmPending(wmCtx, staged.id), /No ticket was filed/);
      assert.equal(trap.count(), 0);
      clearHelpdeskEnv();
      trap.restore();

      process.env.ZAMMAD_URL = BASE;
      process.env.ZAMMAD_API_TOKEN = TOKEN;
      const cancelFake = installFake({ users: [{ id: 42, email: wm.email, active: true }] });
      const toCancel = await sisec.proposeHelpdeskTicket(wmCtx, {
        title: "Hosting question",
        body: "Ask the helpdesk about the lodge website host.",
        area: "hosting",
      });
      assert.equal(cancelFake.calls.length, 0);
      assert.match(toCancel.summary, /Not filed/);
      const cancelled = await sisec.cancelPending(wmCtx, toCancel.id);
      assert.equal(cancelled.status, "cancelled");
      assert.equal(cancelFake.calls.length, 0);
      assert.equal(cancelFake.created.length, 0);
      cancelFake.restore();

      const wmFake = installFake({
        users: [
          { id: 99, email: DECOY, active: true },
          { id: 42, email: "WM@sample-lodge.example", active: true },
          { id: 43, email: wm.email, active: false },
        ],
        me: { id: 7, email: "connection@sample-lodge.example" },
        tokenInError: TOKEN,
      });
      const beforePropose = wmFake.calls.length;
      const proposal = await sisec.proposeHelpdeskTicket(wmCtx, {
        title: "Home page still lists the old meeting night",
        body: "The public site shows Thursday. The lodge meets on the second Monday.",
        area: "public_site",
      });
      assert.equal(wmFake.calls.length, beforePropose);
      const filed = await sisec.confirmPending(wmCtx, proposal.id);
      assert.equal(filed.status, "confirmed");
      assert.equal(filed.after.ticketNumber, "10501");
      assert.equal(filed.after.state, "new");
      assert.equal(filed.after.origin, "officer");
      assert.equal(wmFake.created.length, 1);
      assert.equal(posts(wmFake.calls).length, 1);
      const post = posts(wmFake.calls)[0];
      assert.equal(post.body?.customer_id, 42);
      assert.equal(post.body?.group, "Users");
      assert.match(String((post.body?.article as { body?: string }).body), /Sample Lodge No\. 42/);
      assert.match(String((post.body?.article as { body?: string }).body), /Springfield, Illinois/);
      assert.match(String((post.body?.article as { body?: string }).body), /wm@sample-lodge\.example/);
      assert.match(String((post.body?.article as { body?: string }).body), /own helpdesk user/);
      assert.equal(String((post.body?.article as { body?: string }).body).includes(DECOY), false);
      const search = wmFake.calls.find((call) => call.url.includes("/users/search"));
      assert.equal(new URL(search?.url || BASE).searchParams.get("query"), `email:${wm.email}`);
      assert.equal(wmFake.calls.some((call) => call.url.includes("/users/me")), false);
      assertSafeCalls(wmFake.calls, TOKEN);
      assert.equal(JSON.stringify(filed).includes(TOKEN), false);
      await assert.rejects(() => sisec.confirmPending(wmCtx, proposal.id), /no longer pending/);
      assert.equal(posts(wmFake.calls).length, 1);
      wmFake.restore();

      const refused = installFake({
        users: [{ id: 42, email: wm.email, active: true }],
        failCreate: true,
        tokenInError: TOKEN,
      });
      const refusedProposal = await sisec.proposeHelpdeskTicket(wmCtx, {
        title: "Portal sign-in page",
        body: "The officer portal shows a blank page.",
        area: "portal",
      });
      await assert.rejects(() => sisec.confirmPending(wmCtx, refusedProposal.id), (error: unknown) => {
        assert.match(String(error), /No ticket was filed/);
        assert.equal(String(error).includes(TOKEN), false);
        return true;
      });
      assert.equal(refused.created.length, 0);
      assert.equal((await prisma.sisecPendingChange.findUnique({ where: { id: refusedProposal.id } }))?.status, "pending");
      refused.restore();

      clearHelpdeskEnv();
      process.env.ZAMMAD_ENDPOINT = BASE;
      process.env.ZAMMAD_HTTP_TOKEN = ALIAS_TOKEN;
      process.env.ZAMMAD_GROUP = "Website";
      const secretaryFake = installFake({
        users: [{ id: 99, email: DECOY, active: true }],
        me: { id: 7, email: "connection@sample-lodge.example" },
      });
      const secretaryProposal = await sisec.proposeHelpdeskTicket(secretaryCtx, {
        title: "Portal calendar link",
        body: "The officer portal link to the calendar is missing.",
        area: "portal",
      });
      const secretaryFiled = await sisec.confirmPending(secretaryCtx, secretaryProposal.id);
      assert.equal(secretaryFiled.status, "confirmed");
      assert.equal(secretaryFiled.after.origin, "lodgeware");
      assert.equal(secretaryFake.created.length, 1);
      assert.equal(posts(secretaryFake.calls)[0].body?.customer_id, 7);
      assert.equal(posts(secretaryFake.calls)[0].body?.group, "Website");
      assert.match(String((posts(secretaryFake.calls)[0].body?.article as { body?: string }).body), /LodgeWare\/SISec/);
      assert.match(String((posts(secretaryFake.calls)[0].body?.article as { body?: string }).body), /secretary@sample-lodge\.example/);
      assert.equal(secretaryFake.calls.filter((call) => call.url.includes("/users/me")).length, 1);
      assert.equal(
        new URL(secretaryFake.calls.find((call) => call.url.includes("/users/search"))?.url || BASE).searchParams.get(
          "query",
        ),
        `email:${secretary.email}`,
      );
      assertSafeCalls(secretaryFake.calls, ALIAS_TOKEN);
      assert.equal(JSON.stringify(secretaryFiled).includes(ALIAS_TOKEN), false);
      secretaryFake.restore();

      clearHelpdeskEnv();
      process.env.ZAMMAD_URL = BASE;
      process.env.ZAMMAD_API_TOKEN = TOKEN;
      process.env.ZAMMAD_ORIGIN_USER_ID = "15";
      const adminFake = installFake({
        users: [
          { id: 3, email: admin.email, active: true },
          { id: 4, email: admin.email, login: admin.email, active: true },
        ],
        me: { id: 8, email: "connection@sample-lodge.example" },
      });
      const adminProposal = await sisec.proposeHelpdeskTicket(adminCtx, {
        title: "LodgeWare hosting certificate",
        body: "The hosted lodge website shows a certificate warning.",
        area: "hosting",
      });
      const adminFiled = await sisec.confirmPending(adminCtx, adminProposal.id);
      assert.equal(adminFiled.after.origin, "lodgeware");
      assert.equal(adminFake.created.length, 1);
      assert.equal(posts(adminFake.calls)[0].body?.customer_id, 15);
      assert.match(String((posts(adminFake.calls)[0].body?.article as { body?: string }).body), /more than one helpdesk user/);
      assert.equal(adminFake.calls.some((call) => call.url.includes("/users/me")), false);
      assertSafeCalls(adminFake.calls, TOKEN);
      adminFake.restore();

      const planted = await prisma.sisecPendingChange.create({
        data: {
          lodgeId: lodge.id,
          userId: treasurer.id,
          userEmail: treasurer.email,
          kind: "helpdesk_ticket",
          targetId: "public_site",
          action: "file_helpdesk_ticket",
          beforeJson: "{}",
          afterJson: JSON.stringify({
            title: "Should not file",
            body: "A treasurer must not confirm this.",
            area: "Public website",
            areaKey: "public_site",
          }),
          previewHtml: "<p>preview</p>",
          summary: "Treasurer must not file",
          status: "pending",
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      const denied = installTrap();
      await assert.rejects(() => sisec.confirmPending(treasurerCtx, planted.id), /Worshipful Master, Secretary, or an admin/);
      assert.equal(denied.count(), 0);
      assert.equal((await prisma.sisecPendingChange.findUnique({ where: { id: planted.id } }))?.status, "pending");
      denied.restore();

      const retry = await prisma.sisecPendingChange.create({
        data: {
          lodgeId: lodge.id,
          userId: wm.id,
          userEmail: wm.email,
          kind: "helpdesk_ticket",
          targetId: "hosting",
          action: "file_helpdesk_ticket",
          beforeJson: "{}",
          afterJson: JSON.stringify({
            title: "Already sent",
            body: "This preview already has a ticket id.",
            area: "LodgeWare hosting",
            areaKey: "hosting",
            helpdeskFiled: true,
            ticketId: 501,
            origin: "officer",
          }),
          previewHtml: "<p>preview</p>",
          summary: "Retry",
          status: "pending",
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      const retryFake = installFake({ users: [{ id: 42, email: wm.email, active: true }] });
      const retried = await sisec.confirmPending(wmCtx, retry.id);
      assert.equal(retried.status, "confirmed");
      assert.equal(retried.after.origin, "officer");
      assert.equal(retryFake.created.length, 0);
      assert.equal(posts(retryFake.calls).length, 0);
      assert.equal(retryFake.calls.filter((call) => call.method === "GET" && call.url.includes("/tickets/501")).length, 1);
      retryFake.restore();

      const logs = JSON.stringify(await prisma.contentChangeLog.findMany({ where: { lodgeId: lodge.id } }));
      assert.equal(logs.includes(TOKEN), false);
      assert.equal(logs.includes(ALIAS_TOKEN), false);
      assert.equal(await prisma.user.count(), usersBefore);
      assert.equal(await prisma.sisecPendingChange.count({ where: { lodgeId: other.id } }), 0);
      const lodgeRow = await prisma.lodge.findUnique({ where: { id: lodge.id } });
      assert.equal(lodgeRow?.name, "Sample Lodge");
      assert.equal(lodgeRow?.number, "42");
      assert.equal(lodgeRow?.city, "Springfield");
      assert.equal(lodgeRow?.state, "Illinois");
    });
  } finally {
    globalThis.fetch = fetchBefore;
    restoreEnv(envBefore);
  }
});
