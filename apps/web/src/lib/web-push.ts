import { createHash } from "crypto";
import webpush from "web-push";
import { prisma } from "@/lib/db";
import {
  decideClaim,
  deliverMeetingNotice,
  deliverMeetingReminder,
  meetingVisibleToMembers,
  notifyNewAnnouncementSafely,
  PUSH_KIND,
  type MeetingSnapshot,
} from "@/lib/meeting-push";
import { getLodge, getModules } from "@/lib/tenant";
import {
  memberFanoutWhere,
  pushStatusOutcome,
  readVapidConfig,
  reminderLeadMs,
  safePushError,
  selfTestSubscriptionWhere,
  settlePushResult,
  type PushPayload,
  type PushSendResult,
} from "@/lib/web-push-util";

export {
  parseSubscription,
  safePushError,
  type ParsedSubscription,
} from "@/lib/web-push-util";

export type { PushPayload, PushSendResult };

function envBag() {
  return process.env;
}

export function vapidPublicKey(): string | null {
  return readVapidConfig(envBag())?.publicKey ?? null;
}

export function isWebPushConfigured(): boolean {
  return readVapidConfig(envBag()) !== null;
}

let vapidStamp = "";

function configureVapid(): void {
  const cfg = readVapidConfig(envBag());
  if (!cfg) throw new Error("Web push is not configured");
  const stamp = createHash("sha256")
    .update(`${cfg.subject}\n${cfg.publicKey}\n${cfg.privateKey}`)
    .digest("hex");
  if (stamp === vapidStamp) return;
  webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
  vapidStamp = stamp;
}

function statusCodeOf(err: unknown): number {
  if (!err || typeof err !== "object" || !("statusCode" in err)) return 0;
  const code = Number((err as { statusCode?: number }).statusCode);
  return Number.isFinite(code) ? code : 0;
}

async function deliverOne(
  sub: { id: string; endpoint: string; p256dh: string; auth: string },
  payload: PushPayload,
): Promise<"sent" | "gone" | "failed"> {
  configureVapid();
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        url: payload.url.startsWith("/") && !payload.url.startsWith("//") ? payload.url : "/portal",
      }),
    );
    return settlePushResult("sent", async () => {});
  } catch (err) {
    const outcome = pushStatusOutcome(statusCodeOf(err));
    if (outcome !== "gone") {
      console.error("web-push delivery failed:", safePushError(err));
    }
    return settlePushResult(outcome === "sent" ? "failed" : outcome, async () => {
      await prisma.pushSubscription.deleteMany({ where: { id: sub.id } });
    });
  }
}

async function sendToWhere(
  where: { lodgeId: string; userId?: string; user: { active: true } },
  payload: PushPayload,
): Promise<PushSendResult> {
  const result: PushSendResult = { sent: 0, gone: 0, failed: 0 };
  if (!isWebPushConfigured()) return result;
  const subs = await prisma.pushSubscription.findMany({
    where,
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });
  for (const sub of subs) {
    result[await deliverOne(sub, payload)] += 1;
  }
  return result;
}

export async function sendPushToUser(opts: {
  lodgeId: string;
  userId: string;
  payload: PushPayload;
}): Promise<PushSendResult> {
  return sendToWhere(selfTestSubscriptionWhere(opts.lodgeId, opts.userId), opts.payload);
}

export async function sendPushToMembers(lodgeId: string, payload: PushPayload): Promise<PushSendResult> {
  return sendToWhere(memberFanoutWhere(lodgeId), payload);
}

function isUniqueConflict(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && "code" in err && (err as { code?: string }).code === "P2002");
}

async function claimDelivery(
  lodgeId: string,
  eventId: string,
  input: { kind: string; fingerprint: string; startsAt: Date | null },
): Promise<"proceed" | "duplicate"> {
  const where = {
    lodgeId_eventId_kind_fingerprint: {
      lodgeId,
      eventId,
      kind: input.kind,
      fingerprint: input.fingerprint,
    },
  };
  const existing = await prisma.pushDelivery.findUnique({ where });
  const now = new Date();
  if (existing) {
    if (decideClaim(existing, now) === "duplicate") return "duplicate";
    const updated = await prisma.pushDelivery.updateMany({
      where: { id: existing.id, status: "claimed", claimedAt: existing.claimedAt },
      data: { claimedAt: now, startsAt: input.startsAt },
    });
    return updated.count === 1 ? "proceed" : "duplicate";
  }
  try {
    await prisma.pushDelivery.create({
      data: {
        lodgeId,
        eventId,
        kind: input.kind,
        fingerprint: input.fingerprint,
        startsAt: input.startsAt,
        status: "claimed",
        claimedAt: now,
      },
    });
    return "proceed";
  } catch (err) {
    if (isUniqueConflict(err)) return "duplicate";
    throw err;
  }
}

async function releaseDelivery(
  lodgeId: string,
  eventId: string,
  input: { kind: string; fingerprint: string },
): Promise<void> {
  await prisma.pushDelivery.deleteMany({
    where: {
      lodgeId,
      eventId,
      kind: input.kind,
      fingerprint: input.fingerprint,
      status: "claimed",
    },
  });
}

async function markDeliverySent(
  lodgeId: string,
  eventId: string,
  input: { kind: string; fingerprint: string },
): Promise<void> {
  await prisma.pushDelivery.updateMany({
    where: { lodgeId, eventId, kind: input.kind, fingerprint: input.fingerprint },
    data: { status: "sent", sentAt: new Date() },
  });
}

async function lodgeGate(lodgeId: string): Promise<
  | { ok: false }
  | { ok: true; lodge: { id: string; timezone: string }; moduleOn: boolean; configured: boolean }
> {
  const lodge = await getLodge();
  if (lodge.id !== lodgeId) return { ok: false };
  return {
    ok: true,
    lodge: { id: lodge.id, timezone: lodge.timezone },
    moduleOn: getModules(lodge).push === true,
    configured: isWebPushConfigured(),
  };
}

export async function notifyNewAnnouncement(opts: { lodgeId: string; title: string }): Promise<void> {
  try {
    const gate = await lodgeGate(opts.lodgeId);
    if (!gate.ok) return;
    await notifyNewAnnouncementSafely({
      title: opts.title,
      moduleOn: gate.moduleOn,
      configured: gate.configured,
      send: (payload) => sendPushToMembers(gate.lodge.id, payload),
    });
  } catch (err) {
    console.error("announcement push skipped:", safePushError(err));
  }
}

export async function notifyMeetingWrite(opts: {
  lodgeId: string;
  kind: "created" | "updated";
  before: MeetingSnapshot | null;
  after: MeetingSnapshot;
}): Promise<void> {
  try {
    if (!meetingVisibleToMembers(opts.after)) return;
    const gate = await lodgeGate(opts.lodgeId);
    if (!gate.ok) return;
    await deliverMeetingNotice({
      kind: opts.kind,
      before: opts.before,
      after: opts.after,
      timeZone: gate.lodge.timezone,
      moduleOn: gate.moduleOn,
      configured: gate.configured,
      claim: (input) => claimDelivery(gate.lodge.id, opts.after.id, input),
      release: (input) => releaseDelivery(gate.lodge.id, opts.after.id, input),
      markSent: (input) => markDeliverySent(gate.lodge.id, opts.after.id, input),
      send: (payload) => sendPushToMembers(gate.lodge.id, payload),
    });
  } catch (err) {
    console.error("meeting push skipped:", safePushError(err));
  }
}

export async function executeDueReminders(now = new Date()) {
  const empty = { sent: 0, skipped: 0, duplicate: 0, failed: 0 };
  let lodge: Awaited<ReturnType<typeof getLodge>>;
  try {
    lodge = await getLodge();
  } catch (err) {
    console.error("meeting reminder tick skipped:", safePushError(err));
    return empty;
  }
  const moduleOn = getModules(lodge).push === true;
  const configured = isWebPushConfigured();
  if (!moduleOn || !configured) return empty;
  const leadMs = reminderLeadMs(process.env.WEB_PUSH_REMINDER_LEAD_HOURS);
  const events = await prisma.event.findMany({
    where: {
      lodgeId: lodge.id,
      dateTbd: false,
      startsAt: { gt: now, lte: new Date(now.getTime() + leadMs) },
    },
    select: {
      id: true,
      title: true,
      kind: true,
      startsAt: true,
      location: true,
      isPublic: true,
      dateTbd: true,
    },
  });
  const counts = { ...empty };
  for (const event of events) {
    try {
      const covering = await prisma.pushDelivery.findFirst({
        where: {
          lodgeId: lodge.id,
          eventId: event.id,
          status: "sent",
          kind: { in: [PUSH_KIND.created, PUSH_KIND.updated] },
          startsAt: event.startsAt,
          sentAt: { gte: new Date(event.startsAt.getTime() - leadMs) },
        },
        select: { sentAt: true },
      });
      const outcome = await deliverMeetingReminder({
        event,
        timeZone: lodge.timezone,
        now,
        leadMs,
        recentNoticeAt: covering?.sentAt ?? null,
        moduleOn: true,
        configured: true,
        claim: (input) => claimDelivery(lodge.id, event.id, input),
        release: (input) => releaseDelivery(lodge.id, event.id, input),
        markSent: (input) => markDeliverySent(lodge.id, event.id, input),
        send: (payload) => sendPushToMembers(lodge.id, payload),
      });
      if (outcome === "sent") counts.sent += 1;
      else if (outcome === "duplicate") counts.duplicate += 1;
      else if (outcome === "failed") counts.failed += 1;
      else counts.skipped += 1;
    } catch (err) {
      counts.failed += 1;
      console.error("meeting reminder skipped:", safePushError(err));
    }
  }
  return counts;
}
