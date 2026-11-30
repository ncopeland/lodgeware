import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { readFileSync as readFileSyncSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { NEVER_SECRET_NAME } from "../src/lib/lodge-archive.ts";
import {
  decideClaim,
  deliverMeetingNotice,
  deliverMeetingReminder,
  materialMeetingChanges,
  meetingPushCopy,
  meetingPushReachesPublic,
  meetingVisibleToMembers,
  notifyNewAnnouncementSafely,
  runReminderPass,
  shouldSendReminder,
  type MeetingSnapshot,
  type PushSendFn,
} from "../src/lib/meeting-push.ts";
import { clearTenantCache, getModules } from "../src/lib/tenant.ts";
import {
  memberFanoutWhere,
  parseSubscription,
  pushModuleEnabled,
  pushStatusOutcome,
  pushSubscribeDecision,
  readVapidConfig,
  reminderLeadMs,
  safePushError,
  selfTestSubscriptionWhere,
  settlePushResult,
} from "../src/lib/web-push-util.ts";
import { lodgeSeed, withTempPrisma } from "./temp-db.ts";

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = path.resolve(WEB, "..", "..");
const savedEnv = { ...process.env };

afterEach(() => {
  process.env = { ...savedEnv };
  clearTenantCache();
});

const HOUR = 60 * 60 * 1000;

function meeting(overrides: Partial<MeetingSnapshot> = {}): MeetingSnapshot {
  return {
    id: "evt1",
    title: "Stated meeting",
    kind: "stated",
    startsAt: new Date("2026-12-04T01:30:00.000Z"),
    location: "Lodge hall",
    isPublic: false,
    dateTbd: false,
    ...overrides,
  };
}

function noopClaim() {
  return async () => "proceed" as const;
}

describe("subscription parsing", () => {
  it("parseSubscription accepts a typical browser payload", () => {
    const parsed = parseSubscription({
      endpoint: "https://fcm.googleapis.com/fcm/send/abc",
      keys: { p256dh: "BNc" + "A".repeat(80), auth: "dGVzdGF1dGg" },
    });
    assert.ok(parsed);
    assert.equal(parsed!.endpoint.startsWith("https://"), true);
  });

  it("parseSubscription rejects http, missing keys, and junk", () => {
    assert.equal(parseSubscription(null), null);
    assert.equal(parseSubscription({ endpoint: "http://insecure.example/push" }), null);
    assert.equal(
      parseSubscription({
        endpoint: "https://ok.example/push",
        keys: { p256dh: "short", auth: "x" },
      }),
      null,
    );
    assert.equal(
      parseSubscription({
        endpoint: "https://ok.example/push",
        keys: { p256dh: "not base64!!", auth: "dGVzdGF1dGg" },
      }),
      null,
    );
  });

  it("safePushError redacts endpoints, keys, and long tokens", () => {
    const msg = safePushError(
      new Error(
        "vapid p256dh failed at https://push.example/sub/secret-endpoint abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ",
      ),
    );
    assert.doesNotMatch(msg, /abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ/);
    assert.doesNotMatch(msg, /https:\/\/push\.example/);
    assert.doesNotMatch(msg.toLowerCase(), /vapid/);
    assert.doesNotMatch(msg.toLowerCase(), /p256dh/);
  });
});

describe("VAPID configuration", () => {
  it("VAPID subject comes from the site URL or an explicit env value", () => {
    const fromSite = readVapidConfig({
      WEB_PUSH_VAPID_PUBLIC_KEY: "pub",
      WEB_PUSH_VAPID_PRIVATE_KEY: "priv",
      SITE_URL: "https://lodge.example.com/calendar",
    });
    assert.equal(fromSite?.subject, "https://lodge.example.com");

    const explicit = readVapidConfig({
      WEB_PUSH_VAPID_PUBLIC_KEY: "pub",
      WEB_PUSH_VAPID_PRIVATE_KEY: "priv",
      WEB_PUSH_VAPID_SUBJECT: "mailto:secretary@example.com",
      SITE_URL: "https://lodge.example.com",
    });
    assert.equal(explicit?.subject, "mailto:secretary@example.com");

    const alias = readVapidConfig({
      VAPID_PUBLIC_KEY: "pub",
      VAPID_PRIVATE_KEY: "priv",
      NEXTAUTH_URL: "http://localhost:3000/portal",
    });
    assert.equal(alias?.subject, "http://localhost:3000");
  });

  it("missing VAPID keys or subject means push is not configured", () => {
    assert.equal(
      readVapidConfig({
        WEB_PUSH_VAPID_PUBLIC_KEY: "pub",
        WEB_PUSH_VAPID_PRIVATE_KEY: "priv",
      }),
      null,
    );
    assert.equal(
      readVapidConfig({
        SITE_URL: "https://lodge.example.com",
      }),
      null,
    );
    assert.equal(readVapidConfig({}), null);
    const bareEmail = readVapidConfig({
      WEB_PUSH_VAPID_PUBLIC_KEY: "pub",
      WEB_PUSH_VAPID_PRIVATE_KEY: "priv",
      WEB_PUSH_VAPID_SUBJECT: "secretary@example.com",
    });
    assert.equal(bareEmail, null);
  });

  it("push source does not hardcode a personal VAPID subject", () => {
    for (const rel of ["src/lib/web-push.ts", "src/lib/web-push-util.ts", "src/lib/meeting-push.ts"]) {
      const text = readFileSyncSync(path.join(WEB, rel), "utf8");
      assert.equal(text.includes("ilionit.com"), false, rel);
      assert.equal(/nick@/i.test(text), false, rel);
    }
  });
});

describe("module gate", () => {
  it("push module defaults off", () => {
    assert.equal(pushModuleEnabled({}), false);
    assert.equal(pushModuleEnabled({ file: false, column: false }), false);
    assert.equal(pushModuleEnabled({ file: true, column: false }), true);
    assert.equal(pushModuleEnabled({ file: false, column: true }), true);
    assert.equal(reminderLeadMs(undefined), 24 * HOUR);
    assert.equal(reminderLeadMs("0"), 24 * HOUR);
    assert.equal(reminderLeadMs("12"), 12 * HOUR);
  });

  it("sample tenants keep push off", () => {
    for (const name of ["example", "testlodge"]) {
      const json = JSON.parse(readFileSyncSync(path.join(REPO, "tenants", `${name}.json`), "utf8")) as {
        modules: { push?: boolean };
      };
      assert.equal(json.modules.push, false, name);
    }
  });

  it("tenant file or database column enables push, and both off stays off", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "lw-push-tenant-"));
    try {
      const file = path.join(dir, "tenant.json");
      await writeFile(file, JSON.stringify({ slug: "pushtest", modules: { push: true } }));
      process.env.TENANT_SLUG = "pushtest";
      process.env.TENANT_FILE = file;
      delete process.env.LODGEWARE_DATA;
      clearTenantCache();
      assert.equal(getModules({ modulePush: false }).push, true);
      assert.equal(getModules().push, true);

      await writeFile(file, JSON.stringify({ slug: "pushtest", modules: { push: false } }));
      clearTenantCache();
      assert.equal(getModules({ modulePush: false }).push, false);
      assert.equal(getModules({ modulePush: true }).push, true);
      assert.equal(getModules().push, false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("member subscribe and self-test", () => {
  it("subscribe decision is member-only", () => {
    assert.deepEqual(
      pushSubscribeDecision({
        hasSession: false,
        moduleOn: true,
        configured: true,
        userActive: true,
      }),
      { ok: false, status: 401, error: "Unauthorized" },
    );
    assert.deepEqual(
      pushSubscribeDecision({
        hasSession: true,
        moduleOn: false,
        configured: true,
        userActive: true,
      }),
      { ok: false, status: 404, error: "Not found" },
    );
    assert.deepEqual(
      pushSubscribeDecision({
        hasSession: true,
        moduleOn: true,
        configured: false,
        userActive: true,
      }),
      { ok: false, status: 503, error: "Push is not configured" },
    );
    assert.deepEqual(
      pushSubscribeDecision({
        hasSession: true,
        moduleOn: true,
        configured: true,
        userActive: false,
      }),
      { ok: false, status: 401, error: "Unauthorized" },
    );
    assert.deepEqual(
      pushSubscribeDecision({
        hasSession: true,
        moduleOn: true,
        configured: true,
        userActive: true,
      }),
      { ok: true },
    );
  });

  it("self-test targets only the calling user", () => {
    const where = selfTestSubscriptionWhere("lodge-1", "user-a");
    assert.equal(where.userId, "user-a");
    assert.equal(where.lodgeId, "lodge-1");
    assert.equal(where.user.active, true);
    assert.throws(() => selfTestSubscriptionWhere("lodge-1", "  "), /calling user/);
    const fanout = memberFanoutWhere("lodge-1");
    assert.equal("userId" in fanout, false);
    assert.notEqual(where.userId, "user-b");
  });

  it("self-test route is not limited to a testlodge slug and is not a lodge-wide blast", () => {
    const route = readFileSyncSync(path.join(WEB, "src/app/api/push/test/route.ts"), "utf8");
    assert.equal(route.includes("testlodge"), false);
    assert.equal(route.includes("sendPushToLodge"), false);
    assert.equal(route.includes("sendPushToUser"), true);
  });

  it("stale 404 and 410 subscriptions are removed", async () => {
    assert.equal(pushStatusOutcome(404), "gone");
    assert.equal(pushStatusOutcome(410), "gone");
    assert.equal(pushStatusOutcome(500), "failed");
    assert.equal(pushStatusOutcome(201), "sent");
    let removed = 0;
    assert.equal(
      await settlePushResult("gone", async () => {
        removed += 1;
      }),
      "gone",
    );
    assert.equal(removed, 1);
    assert.equal(
      await settlePushResult("sent", async () => {
        throw new Error("kept subscription should not be removed");
      }),
      "sent",
    );
    assert.equal(NEVER_SECRET_NAME.test("WEB_PUSH_VAPID_PRIVATE_KEY"), true);
    assert.equal(NEVER_SECRET_NAME.test("VAPID_PRIVATE_KEY"), true);
  });
});

describe("meeting notifications", () => {
  const now = new Date("2026-12-03T13:30:00.000Z");
  const leadMs = 24 * HOUR;

  function dueEvent(overrides: Partial<MeetingSnapshot> = {}): MeetingSnapshot {
    return meeting({
      startsAt: new Date(now.getTime() + 2 * HOUR),
      ...overrides,
    });
  }

  function sender(calls: { n: number; urls: string[] }): PushSendFn {
    return async (payload) => {
      calls.n += 1;
      calls.urls.push(payload.url);
      return { sent: 1, gone: 0, failed: 0 };
    };
  }

  it("module off does not send a meeting reminder", async () => {
    const calls = { n: 0, urls: [] as string[] };
    const result = await runReminderPass({
      events: [dueEvent()],
      timeZone: "America/Chicago",
      now,
      leadMs,
      moduleOn: false,
      configured: true,
      claim: async () => {
        throw new Error("should not claim");
      },
      release: async () => {},
      markSent: async () => {},
      send: sender(calls),
    });
    assert.equal(calls.n, 0);
    assert.equal(result.sent, 0);
  });

  it("missing VAPID does not send a meeting reminder", async () => {
    const calls = { n: 0, urls: [] as string[] };
    const result = await runReminderPass({
      events: [dueEvent({ isPublic: true })],
      timeZone: "America/Chicago",
      now,
      leadMs,
      moduleOn: true,
      configured: false,
      claim: async () => {
        throw new Error("should not claim");
      },
      release: async () => {},
      markSent: async () => {},
      send: sender(calls),
    });
    assert.equal(calls.n, 0);
    assert.equal(result.sent, 0);
  });

  it("meeting reminder skips Date TBD and does not use a public URL", async () => {
    const calls = { n: 0, urls: [] as string[] };
    const tbd = dueEvent({
      dateTbd: true,
      startsAt: new Date("2099-12-31T12:00:00.000Z"),
      title: "Table lodge",
    });
    const decision = shouldSendReminder({
      event: tbd,
      now,
      leadMs,
      recentNoticeAt: null,
    });
    assert.equal(decision.send, false);
    assert.equal(decision.reason, "date_tbd");
    const result = await runReminderPass({
      events: [tbd, dueEvent({ isPublic: false, id: "closed1" })],
      timeZone: "America/Chicago",
      now,
      leadMs,
      moduleOn: true,
      configured: true,
      claim: noopClaim(),
      release: async () => {},
      markSent: async () => {},
      send: sender(calls),
    });
    assert.equal(result.sent, 1);
    assert.equal(calls.n, 1);
    assert.equal(calls.urls[0].startsWith("/portal/"), true);
    assert.equal(calls.urls[0].startsWith("/calendar"), false);
    assert.equal(meetingPushReachesPublic(), false);
    assert.equal(meetingVisibleToMembers({ isPublic: false }), true);
  });

  it("degree meeting copy does not say tyled and uses the lodge timezone", () => {
    const copy = meetingPushCopy({
      event: meeting({
        id: "deg1",
        title: "Fellowcraft degree",
        kind: "degree",
        isPublic: false,
        location: null,
      }),
      timeZone: "America/Chicago",
      reason: "reminder",
    });
    assert.ok(copy);
    assert.equal(/tyled/i.test(JSON.stringify(copy)), false);
    assert.equal(copy!.title, "Fellowcraft degree");
    assert.match(copy!.body, /Dec 3/);
    assert.match(copy!.body, /7:30/);
    assert.match(copy!.body, /PM/);
    assert.doesNotMatch(copy!.body, /Dec 4/);
    assert.equal(copy!.url, "/portal/calendar#event-deg1");
    const src = readFileSyncSync(path.join(WEB, "src/lib/meeting-push.ts"), "utf8");
    assert.equal(/tyled/i.test(src), false);
  });

  it("Date TBD notices do not include a clock time", () => {
    const copy = meetingPushCopy({
      event: meeting({
        title: "Table lodge",
        kind: "dinner",
        dateTbd: true,
        isPublic: true,
        startsAt: new Date("2099-12-31T12:00:00.000Z"),
        location: "Dining room",
      }),
      timeZone: "America/Chicago",
      reason: "created",
    });
    assert.ok(copy);
    assert.match(copy!.body, /Date TBD/);
    assert.match(copy!.body, /Dining room/);
    assert.doesNotMatch(copy!.body, /2099/);
    assert.doesNotMatch(copy!.body, /\d{1,2}:\d{2}/);
    assert.equal(copy!.url.startsWith("/portal/calendar"), true);
  });

  it("a sent or fresh claim is a duplicate and a stale claim can be taken over", () => {
    const now = new Date("2026-12-03T13:30:00.000Z");
    assert.equal(decideClaim(null, now), "proceed");
    assert.equal(
      decideClaim({ status: "sent", claimedAt: new Date(now.getTime() - 60_000) }, now),
      "duplicate",
    );
    assert.equal(
      decideClaim({ status: "claimed", claimedAt: new Date(now.getTime() - 60_000) }, now),
      "duplicate",
    );
    assert.equal(
      decideClaim({ status: "claimed", claimedAt: new Date(now.getTime() - 16 * 60 * 1000) }, now),
      "proceed",
    );
  });

  it("meeting reminder is not sent twice for the same start", async () => {
    const calls = { n: 0, urls: [] as string[] };
    const claimed = new Set<string>();
    const event = dueEvent({ isPublic: false, kind: "degree", title: "Entered Apprentice degree" });
    const claim = async (input: { kind: string; fingerprint: string }) => {
      const key = `${input.kind}:${input.fingerprint}`;
      if (claimed.has(key)) return "duplicate" as const;
      claimed.add(key);
      return "proceed" as const;
    };
    const deps = {
      event,
      timeZone: "America/Chicago",
      now,
      leadMs,
      recentNoticeAt: null,
      moduleOn: true,
      configured: true,
      claim,
      release: async () => {},
      markSent: async () => {},
      send: sender(calls),
    };
    assert.equal(await deliverMeetingReminder(deps), "sent");
    assert.equal(await deliverMeetingReminder(deps), "duplicate");
    assert.equal(calls.n, 1);
    assert.equal(/tyled/i.test(event.title + event.kind), false);
  });

  it("a recent create notice suppresses a duplicate reminder", async () => {
    const event = dueEvent();
    const inside = shouldSendReminder({
      event,
      now,
      leadMs,
      recentNoticeAt: new Date(now.getTime() - HOUR),
    });
    assert.equal(inside.send, false);
    assert.equal(inside.reason, "covered_by_notice");
    const earlier = shouldSendReminder({
      event,
      now,
      leadMs,
      recentNoticeAt: new Date(now.getTime() - 5 * 24 * HOUR),
    });
    assert.equal(earlier.send, true);
    assert.equal(earlier.reason, "due");
  });

  it("material meeting changes are title, time, and location", () => {
    const base = {
      title: "Stated meeting",
      startsAt: new Date("2026-12-04T01:30:00.000Z"),
      location: "Lodge hall",
      dateTbd: false,
    };
    assert.deepEqual(materialMeetingChanges(base, { ...base, title: "Special communication" }), ["title"]);
    assert.deepEqual(materialMeetingChanges(base, { ...base, location: "Dining room" }), ["location"]);
    assert.deepEqual(
      materialMeetingChanges(base, { ...base, startsAt: new Date("2026-12-05T01:30:00.000Z") }),
      ["time"],
    );
    assert.deepEqual(
      materialMeetingChanges(
        { ...base, dateTbd: true },
        { ...base, dateTbd: true, startsAt: new Date("2099-01-01T00:00:00.000Z") },
      ),
      [],
    );
    assert.deepEqual(materialMeetingChanges(base, { ...base, dateTbd: true }), ["time"]);
    assert.deepEqual(materialMeetingChanges(base, { ...base }), []);
  });

  it("a description-only save does not notify", async () => {
    const calls = { n: 0, urls: [] as string[] };
    const event = meeting();
    const outcome = await deliverMeetingNotice({
      kind: "updated",
      before: event,
      after: event,
      timeZone: "America/Chicago",
      moduleOn: true,
      configured: true,
      claim: async () => {
        throw new Error("should not claim");
      },
      release: async () => {},
      markSent: async () => {},
      send: sender(calls),
    });
    assert.equal(outcome, "skipped");
    assert.equal(calls.n, 0);
  });

  it("announcement push does not throw when delivery fails", async () => {
    const logs: string[] = [];
    const orig = console.error;
    console.error = (...args: unknown[]) => {
      logs.push(args.map((part) => String(part)).join(" "));
    };
    try {
      await notifyNewAnnouncementSafely({
        title: "Stated meeting moved",
        moduleOn: true,
        configured: true,
        send: async () => {
          throw new Error(
            "https://push.example/endpoint/secret-endpoint vapid abcdefghijklmnopqrstuvwxyz0123456789ABCDEF",
          );
        },
      });
      await notifyNewAnnouncementSafely({
        title: "Off",
        moduleOn: false,
        configured: true,
        send: async () => {
          throw new Error("should not send");
        },
      });
    } finally {
      console.error = orig;
    }
    assert.equal(logs.length, 1);
    assert.doesNotMatch(logs[0], /https:\/\/push\.example/);
    assert.doesNotMatch(logs[0], /abcdefghijklmnopqrstuvwxyz0123456789ABCDEF/);
  });

  it("push delivery unique index rejects a second reminder claim", async () => {
    await withTempPrisma(async (prisma) => {
      const lodge = await prisma.lodge.create({
        data: lodgeSeed("pushlodge", "Push Lodge"),
      });
      const event = await prisma.event.create({
        data: {
          lodgeId: lodge.id,
          title: "Stated meeting",
          startsAt: new Date("2026-12-04T01:30:00.000Z"),
          isPublic: false,
        },
      });
      const data = {
        lodgeId: lodge.id,
        eventId: event.id,
        kind: "meeting_reminder",
        fingerprint: event.startsAt.toISOString(),
        startsAt: event.startsAt,
        status: "sent",
      };
      await prisma.pushDelivery.create({ data });
      await assert.rejects(
        () => prisma.pushDelivery.create({ data }),
        (err: { code?: string }) => err.code === "P2002",
      );
      const row = await prisma.lodge.findUnique({ where: { id: lodge.id } });
      assert.equal(row?.modulePush, false);
    });
  });

  it("service worker opens a members path from a notification click", () => {
    const sw = readFileSyncSync(path.join(WEB, "public/sw.js"), "utf8");
    assert.match(sw, /notificationclick/);
    assert.match(sw, /function notificationUrl/);
    assert.match(sw, /startsWith\("\/\/"\)/);
    assert.match(sw, /pathname\.startsWith\("\/portal"\)/);
    assert.match(sw, /pathname\.startsWith\("\/api"\)/);
    assert.match(sw, /pathname\.startsWith\("\/login"\)/);
    assert.doesNotMatch(sw, /\/offline/);
    assert.match(sw, /lodgeware-v3/);
  });
});
