import { createHash } from "crypto";
import { safePushError, type PushPayload, type PushSendResult } from "@/lib/web-push-util";

export type MeetingSnapshot = {
  id: string;
  title: string;
  kind: string;
  startsAt: Date;
  location: string | null;
  isPublic: boolean;
  dateTbd: boolean;
};

export const PUSH_KIND = {
  created: "meeting_created",
  updated: "meeting_updated",
  reminder: "meeting_reminder",
} as const;

export type ClaimInput = {
  kind: string;
  fingerprint: string;
  startsAt: Date | null;
};

export type ClaimFn = (input: ClaimInput) => Promise<"proceed" | "duplicate">;
export type ReleaseFn = (input: { kind: string; fingerprint: string }) => Promise<void>;
export type MarkSentFn = (input: { kind: string; fingerprint: string }) => Promise<void>;
export type PushSendFn = (payload: PushPayload) => Promise<PushSendResult>;

export type ReminderPassCounts = {
  sent: number;
  skipped: number;
  duplicate: number;
  failed: number;
};

const EMPTY_PASS: ReminderPassCounts = { sent: 0, skipped: 0, duplicate: 0, failed: 0 };

/** Members calendar shows every lodge event, including closed ones. */
export function meetingVisibleToMembers(event: { isPublic: boolean }): boolean {
  return event.isPublic === true || event.isPublic === false;
}

/** Web Push is never addressed to the public site. */
export function meetingPushReachesPublic(): boolean {
  return false;
}

export function membersEventUrl(eventId: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(eventId)) return "/portal/calendar";
  return `/portal/calendar#event-${eventId}`;
}

function cleanLocation(location: string | null | undefined): string {
  return (location ?? "").trim();
}

export function materialMeetingChanges(
  before: Pick<MeetingSnapshot, "title" | "startsAt" | "location" | "dateTbd">,
  after: Pick<MeetingSnapshot, "title" | "startsAt" | "location" | "dateTbd">,
): Array<"title" | "time" | "location"> {
  const changes: Array<"title" | "time" | "location"> = [];
  if (before.title.trim() !== after.title.trim()) changes.push("title");
  const timeChanged =
    before.dateTbd !== after.dateTbd ||
    (!before.dateTbd &&
      !after.dateTbd &&
      before.startsAt.getTime() !== after.startsAt.getTime());
  if (timeChanged) changes.push("time");
  if (cleanLocation(before.location) !== cleanLocation(after.location)) changes.push("location");
  return changes;
}

export function noticeFingerprint(
  event: Pick<MeetingSnapshot, "title" | "startsAt" | "location" | "dateTbd">,
): string {
  const when = event.dateTbd ? "tbd" : event.startsAt.toISOString();
  const raw = [when, event.title.trim(), cleanLocation(event.location)].join("\n");
  return createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

export function formatMeetingWhen(startsAt: Date, timeZone: string): string | null {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(startsAt);
  } catch {
    return null;
  }
}

const NOTICE_LABEL = {
  reminder: "Reminder",
  created: "Added",
  updated: "Updated",
} as const;

/**
 * Notification copy uses the event title, the start time in the lodge
 * timezone, and the location when one is stored. Date TBD has no clock time.
 */
export function meetingPushCopy(opts: {
  event: MeetingSnapshot;
  timeZone: string;
  reason: "reminder" | "created" | "updated";
}): PushPayload | null {
  const title = opts.event.title.trim().slice(0, 120);
  if (!title) return null;
  const location = cleanLocation(opts.event.location).slice(0, 160);
  let detail: string;
  if (opts.event.dateTbd) {
    detail = "Date TBD";
  } else {
    const when = formatMeetingWhen(opts.event.startsAt, opts.timeZone);
    if (!when) return null;
    detail = when;
  }
  if (location) detail = `${detail} · ${location}`;
  const url = membersEventUrl(opts.event.id);
  if (!url.startsWith("/portal/")) return null;
  return {
    title,
    body: `${NOTICE_LABEL[opts.reason]} · ${detail}`.slice(0, 240),
    url,
  };
}

export type ReminderDecision = {
  send: boolean;
  reason: "date_tbd" | "already_started" | "too_early" | "covered_by_notice" | "due" | "no_title";
  fingerprint: string;
};

export function shouldSendReminder(opts: {
  event: Pick<MeetingSnapshot, "title" | "startsAt" | "dateTbd">;
  now: Date;
  leadMs: number;
  recentNoticeAt: Date | null;
}): ReminderDecision {
  const fingerprint = opts.event.startsAt.toISOString();
  if (!opts.event.title.trim()) return { send: false, reason: "no_title", fingerprint };
  if (opts.event.dateTbd) return { send: false, reason: "date_tbd", fingerprint };
  if (opts.event.startsAt.getTime() <= opts.now.getTime()) {
    return { send: false, reason: "already_started", fingerprint };
  }
  if (opts.event.startsAt.getTime() > opts.now.getTime() + opts.leadMs) {
    return { send: false, reason: "too_early", fingerprint };
  }
  if (opts.recentNoticeAt) {
    const windowStart = opts.event.startsAt.getTime() - opts.leadMs;
    const sent = opts.recentNoticeAt.getTime();
    if (sent >= windowStart && sent <= opts.now.getTime()) {
      return { send: false, reason: "covered_by_notice", fingerprint };
    }
  }
  return { send: true, reason: "due", fingerprint };
}

export const STALE_CLAIM_MS = 15 * 60 * 1000;

export function decideClaim(
  existing: { status: string; claimedAt: Date } | null,
  now: Date,
  staleMs = STALE_CLAIM_MS,
): "proceed" | "duplicate" {
  if (!existing) return "proceed";
  if (existing.status === "sent") return "duplicate";
  if (now.getTime() - existing.claimedAt.getTime() >= staleMs) return "proceed";
  return "duplicate";
}

async function finishSend(
  key: { kind: string; fingerprint: string },
  result: PushSendResult,
  release: ReleaseFn,
  markSent: MarkSentFn,
): Promise<"sent" | "failed"> {
  if (result.failed > 0 && result.sent === 0) {
    await release(key);
    return "failed";
  }
  await markSent(key);
  return "sent";
}

export async function deliverMeetingNotice(opts: {
  kind: "created" | "updated";
  before: MeetingSnapshot | null;
  after: MeetingSnapshot;
  timeZone: string;
  moduleOn: boolean;
  configured: boolean;
  claim: ClaimFn;
  release: ReleaseFn;
  markSent: MarkSentFn;
  send: PushSendFn;
}): Promise<"sent" | "skipped" | "duplicate" | "failed"> {
  if (!opts.moduleOn || !opts.configured) return "skipped";
  if (!meetingVisibleToMembers(opts.after) || meetingPushReachesPublic()) return "skipped";
  if (opts.kind === "updated") {
    if (!opts.before) return "skipped";
    if (materialMeetingChanges(opts.before, opts.after).length === 0) return "skipped";
  }
  const payload = meetingPushCopy({
    event: opts.after,
    timeZone: opts.timeZone,
    reason: opts.kind,
  });
  if (!payload) return "skipped";
  const key = {
    kind: opts.kind === "created" ? PUSH_KIND.created : PUSH_KIND.updated,
    fingerprint: opts.kind === "created" ? "created" : noticeFingerprint(opts.after),
  };
  const claimed = await opts.claim({
    ...key,
    startsAt: opts.after.dateTbd ? null : opts.after.startsAt,
  });
  if (claimed === "duplicate") return "duplicate";
  try {
    const result = await opts.send(payload);
    return await finishSend(key, result, opts.release, opts.markSent);
  } catch (err) {
    try {
      await opts.release(key);
    } catch {
      /* claim release is best-effort */
    }
    throw err;
  }
}

export async function deliverMeetingReminder(opts: {
  event: MeetingSnapshot;
  timeZone: string;
  now: Date;
  leadMs: number;
  recentNoticeAt: Date | null;
  moduleOn: boolean;
  configured: boolean;
  claim: ClaimFn;
  release: ReleaseFn;
  markSent: MarkSentFn;
  send: PushSendFn;
}): Promise<"sent" | "skipped" | "duplicate" | "failed"> {
  if (!opts.moduleOn || !opts.configured) return "skipped";
  if (meetingPushReachesPublic()) return "skipped";
  const decision = shouldSendReminder({
    event: opts.event,
    now: opts.now,
    leadMs: opts.leadMs,
    recentNoticeAt: opts.recentNoticeAt,
  });
  if (!decision.send) return "skipped";
  const payload = meetingPushCopy({
    event: opts.event,
    timeZone: opts.timeZone,
    reason: "reminder",
  });
  if (!payload || !payload.url.startsWith("/portal/")) return "skipped";
  const key = { kind: PUSH_KIND.reminder, fingerprint: decision.fingerprint };
  const claimed = await opts.claim({ ...key, startsAt: opts.event.startsAt });
  if (claimed === "duplicate") return "duplicate";
  try {
    const result = await opts.send(payload);
    return await finishSend(key, result, opts.release, opts.markSent);
  } catch (err) {
    try {
      await opts.release(key);
    } catch {
      /* claim release is best-effort */
    }
    throw err;
  }
}

export async function runReminderPass(opts: {
  events: MeetingSnapshot[];
  timeZone: string;
  now: Date;
  leadMs: number;
  moduleOn: boolean;
  configured: boolean;
  recentNoticeAtFor?: (event: MeetingSnapshot) => Date | null | Promise<Date | null>;
  claim: ClaimFn;
  release: ReleaseFn;
  markSent: MarkSentFn;
  send: PushSendFn;
}): Promise<ReminderPassCounts> {
  if (!opts.moduleOn || !opts.configured) {
    return { ...EMPTY_PASS, skipped: opts.events.length };
  }
  const counts: ReminderPassCounts = { ...EMPTY_PASS };
  for (const event of opts.events) {
    const recentNoticeAt = opts.recentNoticeAtFor ? await opts.recentNoticeAtFor(event) : null;
    const outcome = await deliverMeetingReminder({
      event,
      timeZone: opts.timeZone,
      now: opts.now,
      leadMs: opts.leadMs,
      recentNoticeAt,
      moduleOn: true,
      configured: true,
      claim: opts.claim,
      release: opts.release,
      markSent: opts.markSent,
      send: opts.send,
    });
    if (outcome === "sent") counts.sent += 1;
    else if (outcome === "duplicate") counts.duplicate += 1;
    else if (outcome === "failed") counts.failed += 1;
    else counts.skipped += 1;
  }
  return counts;
}

export async function notifyNewAnnouncementSafely(opts: {
  title: string;
  moduleOn: boolean;
  configured: boolean;
  send: PushSendFn;
}): Promise<void> {
  try {
    if (!opts.moduleOn || !opts.configured) return;
    const title = opts.title.trim().slice(0, 120);
    if (!title) return;
    await opts.send({
      title: "Trestleboard",
      body: title,
      url: "/portal/trestleboard",
    });
  } catch (err) {
    console.error("announcement push skipped:", safePushError(err));
  }
}
