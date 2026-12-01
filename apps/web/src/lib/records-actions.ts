"use server";

/**
 * Edit / delete actions for officer seats, minutes, lodge documents (bylaws),
 * roster, pipeline, and chat. Every destructive action is confirmed in the UI
 * (ConfirmButton), scoped to this instance's lodge, and written to the
 * content change log. Deleted files are moved to uploads/.deleted, not erased.
 */

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { mkdir, rename, writeFile } from "fs/promises";
import path from "path";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getIntegrations, getLodge } from "@/lib/tenant";
import {
  canManageDocuments,
  canManageDues,
  canManageOfficers,
  canManagePipeline,
  canManageRoster,
  canWriteMinutes,
  isOfficer,
} from "@/lib/roles";
import {
  BODY_MAX,
  TITLE_MAX,
  sanitizeMultiline,
  sanitizePlainText,
} from "@/lib/content-sanitize";
import { canLocallyEdit } from "@/lib/source-of-truth";
import { logContentChange } from "@/lib/content-log";
import type { OfficerContext } from "@/lib/officer-auth";
import { SITE_BUILDER_PATH, builderReturnBase, customPageQuery } from "@/lib/site-builder";
import {
  MINUTES_KINDS,
  PIPELINE_STAGES,
  ROSTER_STATUSES,
  RecordError,
  CUSTOM_PAGE_MAX,
  canDeleteChatMessage,
  chargeVoidBlocker,
  checkRecordFile,
  customPageSlug,
  isVoidCharge,
  ledgerToggleBlocker,
  movePage,
  netPaidCents,
  REFUND_METHODS,
  refundCents,
  statusFromPayments,
  voidReason,
  checkTerm,
  flashUrl,
  isPrincipalOffice,
  nextCurrentDocument,
  normalizeOfficeCode,
  oneOf,
  optionalEmail,
  optionalPhone,
  optionalText,
  parseDateInput,
  requiredText,
  rosterDeleteBlocker,
  safeStoredName,
  sameDay,
} from "@/lib/record-rules";

type Ctx = OfficerContext;

/** Any active signed-in user of this lodge. */
async function requirePortalUser(): Promise<Ctx> {
  const session = await getSession();
  const email = session?.user?.email?.toLowerCase().trim();
  if (!session?.user || !email) throw new RecordError("Please sign in again.");
  const lodge = await getLodge();
  if (session.user.lodgeId && session.user.lodgeId !== lodge.id) {
    throw new RecordError("Not allowed.");
  }
  const user = await prisma.user.findUnique({
    where: { lodgeId_email: { lodgeId: lodge.id, email } },
  });
  if (!user?.active) throw new RecordError("Not allowed.");
  return { userId: user.id, email: user.email, role: user.role, lodgeId: lodge.id };
}

async function requireRole(check: (role?: string | null) => boolean): Promise<Ctx> {
  const ctx = await requirePortalUser();
  if (!check(ctx.role)) throw new RecordError("Your role can't change this.");
  return ctx;
}

function uploadRoot() {
  return path.resolve(process.env.UPLOAD_DIR || "./uploads");
}

function insideUploads(p: string) {
  const root = uploadRoot();
  const r = path.resolve(p);
  return r.startsWith(root + path.sep) ? r : null;
}

/** Move a stored file to uploads/.deleted/<area>/ so a mistake can be undone by hand. */
async function retireFile(filePath: string | null | undefined, area: string) {
  if (!filePath) return null;
  const src = insideUploads(filePath);
  if (!src) return null;
  const dir = path.join(uploadRoot(), ".deleted", area);
  await mkdir(dir, { recursive: true });
  const dest = path.join(dir, `${Date.now()}-${path.basename(src)}`);
  try {
    await rename(src, dest);
    return dest;
  } catch {
    return null; // already missing — the record is still removed
  }
}

async function saveUpload(file: File, subdir: string) {
  checkRecordFile(file);
  const dir = path.join(uploadRoot(), subdir);
  await mkdir(dir, { recursive: true });
  const stored = safeStoredName(file.name);
  const filePath = path.join(dir, stored);
  await writeFile(filePath, Buffer.from(await file.arrayBuffer()));
  return { storedName: stored, filePath };
}

function fileFrom(fd: FormData): File | null {
  const f = fd.get("file");
  return f && typeof f === "object" && "size" in f && (f as File).size > 0 ? (f as File) : null;
}

/** Run an action, then redirect with a flash. Unexpected errors get a generic message. */
async function run(
  base: string,
  anchor: string | undefined,
  fn: () => Promise<{ ok: string; anchor?: string; extra?: Record<string, string> }>,
  onError?: { extra?: Record<string, string> },
): Promise<never> {
  let target: string;
  try {
    const r = await fn();
    target = flashUrl(base, "ok", r.ok, r.anchor ?? anchor, r.extra);
  } catch (e) {
    const msg =
      e instanceof RecordError ? e.message : "Could not save. Nothing was changed.";
    if (!(e instanceof RecordError)) console.error("[records]", e);
    target = flashUrl(base, "err", msg, anchor, onError?.extra);
  }
  redirect(target);
}

const id = (fd: FormData) => String(fd.get("id") || "");

/* ------------------------------ Officers ------------------------------ */

function officersLocal() {
  return canLocallyEdit(getIntegrations(), "officers");
}

export async function saveOfficerSeat(fd: FormData) {
  const seatId = id(fd);
  await run("/portal/officers", seatId ? `seat-${seatId}` : undefined, async () => {
    const ctx = await requireRole(canManageOfficers);
    const seat = await prisma.officerSeat.findFirst({ where: { id: seatId, lodgeId: ctx.lodgeId } });
    if (!seat) throw new RecordError("That seat no longer exists.");
    const handoffNotes = optionalText(fd.get("handoffNotes"), 4000);
    const data: Record<string, unknown> = { handoffNotes };
    if (officersLocal()) {
      const termStart = parseDateInput(fd.get("termStart"), "Term start");
      const termEnd = parseDateInput(fd.get("termEnd"), "Term end");
      checkTerm(termStart, termEnd);
      data.title = requiredText(fd.get("title"), "Title", 80);
      data.holderName = optionalText(fd.get("holderName"), 120);
      data.holderEmail = optionalEmail(fd.get("holderEmail"));
      // Keep stored timestamps when the calendar day didn't change.
      if (!sameDay(termStart, seat.termStart)) data.termStart = termStart;
      if (!sameDay(termEnd, seat.termEnd)) data.termEnd = termEnd;
    }
    const changed = Object.keys(data).filter(
      (k) => String((seat as Record<string, unknown>)[k] ?? "") !== String(data[k] ?? ""),
    );
    if (changed.length === 0) return { ok: `${seat.title}: no changes.` };
    await prisma.officerSeat.update({ where: { id: seat.id }, data });
    await logContentChange({
      ctx, action: "update", targetType: "officer", targetId: seat.id,
      summary: `Updated ${seat.office} (${changed.join(", ")})`,
      before: pick(seat, changed), after: pick(data, changed),
    });
    revalidateOfficers();
    return { ok: `${String(data.title ?? seat.title)} saved.` };
  });
}

export async function addOfficerSeat(fd: FormData) {
  await run("/portal/officers", "add-seat", async () => {
    const ctx = await requireRole(canManageOfficers);
    if (!officersLocal()) throw new RecordError("Officers come from Grand View for this lodge.");
    const office = normalizeOfficeCode(fd.get("office"));
    const title = requiredText(fd.get("title"), "Title", 80);
    const termStart = parseDateInput(fd.get("termStart"), "Term start");
    const termEnd = parseDateInput(fd.get("termEnd"), "Term end");
    checkTerm(termStart, termEnd);
    const seats = await prisma.officerSeat.findMany({ where: { lodgeId: ctx.lodgeId } });
    if (seats.some((s) => s.office.toLowerCase() === office.toLowerCase())) {
      throw new RecordError(`There is already a ${office} seat.`);
    }
    const sortOrder = seats.reduce((m, s) => Math.max(m, s.sortOrder), 0) + 1;
    const seat = await prisma.officerSeat.create({
      data: {
        lodgeId: ctx.lodgeId, office, title, sortOrder, source: "local",
        holderName: optionalText(fd.get("holderName"), 120),
        holderEmail: optionalEmail(fd.get("holderEmail")),
        termStart, termEnd,
      },
    });
    await logContentChange({
      ctx, action: "create", targetType: "officer", targetId: seat.id,
      summary: `Added seat ${office} — ${title}`, after: seat,
    });
    revalidateOfficers();
    return { ok: `${title} added.`, anchor: `seat-${seat.id}` };
  });
}

export async function removeOfficerSeat(fd: FormData) {
  await run("/portal/officers", undefined, async () => {
    const ctx = await requireRole(canManageOfficers);
    if (!officersLocal()) throw new RecordError("Officers come from Grand View for this lodge.");
    const seat = await prisma.officerSeat.findFirst({ where: { id: id(fd), lodgeId: ctx.lodgeId } });
    if (!seat) throw new RecordError("That seat no longer exists.");
    if (isPrincipalOffice(seat.office)) {
      throw new RecordError(`${seat.title} is a principal chair and can't be removed. Clear the holder instead.`);
    }
    await prisma.officerSeat.delete({ where: { id: seat.id } });
    await logContentChange({
      ctx, action: "delete", targetType: "officer", targetId: seat.id,
      summary: `Removed seat ${seat.office} — ${seat.title}`, before: seat,
    });
    revalidateOfficers();
    return { ok: `${seat.title} removed.` };
  });
}

function revalidateOfficers() {
  revalidatePath("/portal/officers");
  revalidatePath("/"); // home page officers list
}

/* ------------------------------- Minutes ------------------------------ */

export async function saveMinutes(fd: FormData) {
  const docId = id(fd);
  await run("/portal/minutes", docId ? `min-${docId}` : "add-minutes", async () => {
    const ctx = await requireRole(canWriteMinutes);
    const title = requiredText(fd.get("title"), "Title", 200);
    const meetingDate = parseDateInput(fd.get("meetingDate"), "Meeting date");
    if (!meetingDate) throw new RecordError("Meeting date is required.");
    const kind = oneOf(fd.get("kind"), MINUTES_KINDS, "Kind");
    const summary = optionalText(fd.get("summary"), 4000);
    const file = fileFrom(fd);
    if (file) checkRecordFile(file);

    if (!docId) {
      const up = file ? await saveUpload(file, "minutes") : null;
      const doc = await prisma.minutesDoc.create({
        data: {
          lodgeId: ctx.lodgeId, authorId: ctx.userId, title, kind, meetingDate, summary,
          fileName: file?.name ?? null, filePath: up?.filePath ?? null,
        },
      });
      await logContentChange({ ctx, action: "create", targetType: "minutes", targetId: doc.id, summary: `Added minutes: ${title}` });
      revalidateMinutes();
      return { ok: `${title} saved.`, anchor: `min-${doc.id}` };
    }

    const doc = await prisma.minutesDoc.findFirst({ where: { id: docId, lodgeId: ctx.lodgeId } });
    if (!doc) throw new RecordError("Those minutes no longer exist.");
    const data: Record<string, unknown> = { title, kind, summary };
    if (!sameDay(meetingDate, doc.meetingDate)) data.meetingDate = meetingDate;
    let retired: string | null = null;
    if (file) {
      const up = await saveUpload(file, "minutes");
      data.fileName = file.name;
      data.filePath = up.filePath;
    } else if (fd.get("removeFile") === "on" && doc.filePath) {
      data.fileName = null;
      data.filePath = null;
    }
    const changed = Object.keys(data).filter(
      (k) => String((doc as Record<string, unknown>)[k] ?? "") !== String(data[k] ?? ""),
    );
    if (changed.length === 0) return { ok: `${doc.title}: no changes.` };
    await prisma.minutesDoc.update({ where: { id: doc.id }, data });
    if ("filePath" in data && doc.filePath) retired = await retireFile(doc.filePath, "minutes");
    await logContentChange({
      ctx, action: "update", targetType: "minutes", targetId: doc.id,
      summary: `Edited minutes: ${title} (${changed.join(", ")})${retired ? "; old file kept in .deleted" : ""}`,
      before: pick(doc, changed.filter((k) => k !== "filePath")),
      after: pick(data, changed.filter((k) => k !== "filePath")),
    });
    revalidateMinutes();
    return { ok: `${title} saved.` };
  });
}

export async function deleteMinutes(fd: FormData) {
  await run("/portal/minutes", undefined, async () => {
    const ctx = await requireRole(canWriteMinutes);
    const doc = await prisma.minutesDoc.findFirst({ where: { id: id(fd), lodgeId: ctx.lodgeId } });
    if (!doc) throw new RecordError("Those minutes no longer exist.");
    await prisma.minutesDoc.delete({ where: { id: doc.id } });
    const retired = await retireFile(doc.filePath, "minutes");
    await logContentChange({
      ctx, action: "delete", targetType: "minutes", targetId: doc.id,
      summary: `Deleted minutes: ${doc.title}${retired ? " (file kept in .deleted)" : ""}`,
      before: { ...doc, filePath: retired ?? doc.filePath },
    });
    revalidateMinutes();
    return { ok: `${doc.title} deleted.` };
  });
}

function revalidateMinutes() {
  revalidatePath("/portal/minutes");
  revalidatePath("/portal");
}

/* ---------------------------- Documents (bylaws) ---------------------- */

export async function saveDocumentDetails(fd: FormData) {
  const docId = id(fd);
  await run("/portal/bylaws", `doc-${docId}`, async () => {
    const ctx = await requireRole(canManageDocuments);
    const doc = await prisma.lodgeDocument.findFirst({ where: { id: docId, lodgeId: ctx.lodgeId } });
    if (!doc) throw new RecordError("That document no longer exists.");
    const effectiveAt = parseDateInput(fd.get("effectiveAt"), "Effective date");
    const data: Record<string, unknown> = {
      title: requiredText(fd.get("title"), "Title", 200),
      description: optionalText(fd.get("description"), 2000),
    };
    if (!sameDay(effectiveAt, doc.effectiveAt)) data.effectiveAt = effectiveAt;
    const changed = Object.keys(data).filter(
      (k) => String((doc as Record<string, unknown>)[k] ?? "") !== String(data[k] ?? ""),
    );
    if (changed.length === 0) return { ok: `${doc.title}: no changes.` };
    await prisma.lodgeDocument.update({ where: { id: doc.id }, data });
    await logContentChange({
      ctx, action: "update", targetType: "document", targetId: doc.id,
      summary: `Edited ${doc.kind}: ${String(data.title)} (${changed.join(", ")})`,
      before: pick(doc, changed), after: pick(data, changed),
    });
    revalidatePath("/portal/bylaws");
    return { ok: `${String(data.title)} saved.` };
  });
}

export async function deleteDocumentVersion(fd: FormData) {
  await run("/portal/bylaws", undefined, async () => {
    const ctx = await requireRole(canManageDocuments);
    const doc = await prisma.lodgeDocument.findFirst({ where: { id: id(fd), lodgeId: ctx.lodgeId } });
    if (!doc) throw new RecordError("That version no longer exists.");
    const sameKind = await prisma.lodgeDocument.findMany({ where: { lodgeId: ctx.lodgeId, kind: doc.kind } });
    const promote = nextCurrentDocument(sameKind, doc);
    await prisma.$transaction([
      prisma.lodgeDocument.delete({ where: { id: doc.id } }),
      ...(promote ? [prisma.lodgeDocument.update({ where: { id: promote.id }, data: { current: true } })] : []),
    ]);
    const retired = await retireFile(doc.filePath, "documents");
    await logContentChange({
      ctx, action: "delete", targetType: "document", targetId: doc.id,
      summary: `Deleted ${doc.current ? "current" : "previous"} ${doc.kind} version: ${doc.title}${promote ? `; ${promote.title} is now current` : ""}`,
      before: { ...doc, filePath: retired ?? doc.filePath },
    });
    revalidatePath("/portal/bylaws");
    revalidatePath("/portal");
    return {
      ok: promote
        ? `Deleted. The previous version (${promote.title}) is now current.`
        : `${doc.title} deleted.`,
    };
  });
}

/* -------------------------------- Roster ------------------------------ */

export async function saveRosterMember(fd: FormData) {
  const memberId = id(fd);
  const showInactive = fd.get("inactive") === "1";
  const base = "/portal/roster";
  let target = "";
  try {
    const ctx = await requireRole(canManageRoster);
    const m = await prisma.rosterMember.findFirst({ where: { id: memberId, lodgeId: ctx.lodgeId } });
    if (!m) throw new RecordError("That brother is no longer on the roster.");
    const gvLocked = m.source === "grandview" && !canLocallyEdit(getIntegrations(), "roster");
    const data: Record<string, unknown> = { notes: optionalText(fd.get("notes"), 2000) };
    if (!gvLocked) {
      data.name = requiredText(fd.get("name"), "Name", 120);
      data.email = optionalEmail(fd.get("email"));
      data.phone = optionalPhone(fd.get("phone"));
      const status = oneOf(fd.get("status") ?? "", ROSTER_STATUSES, "Status");
      data.status = status || null;
    }
    const changed = Object.keys(data).filter(
      (k) => String((m as Record<string, unknown>)[k] ?? "") !== String(data[k] ?? ""),
    );
    if (changed.length) {
      await prisma.rosterMember.update({ where: { id: m.id }, data });
      if (changed.includes("email") && data.email) {
        const { ensureRosterUser } = await import("@/lib/roster-users");
        await ensureRosterUser({ lodgeId: ctx.lodgeId, email: String(data.email), name: String(data.name ?? m.name) });
      }
      await logContentChange({
        ctx, action: "update", targetType: "roster", targetId: m.id,
        summary: `Edited roster: ${String(data.name ?? m.name)} (${changed.join(", ")})`,
        before: pick(m, changed), after: pick(data, changed),
      });
      revalidatePath(base);
    }
    target = flashUrl(base, "ok", changed.length ? `${String(data.name ?? m.name)} saved.` : `${m.name}: no changes.`, `m-${m.id}`, showInactive ? { inactive: "1" } : undefined);
  } catch (e) {
    target = flashUrl(base, "err", e instanceof RecordError ? e.message : "Could not save. Nothing was changed.", `m-${memberId}`, showInactive ? { inactive: "1" } : undefined);
    if (!(e instanceof RecordError)) console.error("[records]", e);
  }
  redirect(target);
}

export async function setRosterActive(fd: FormData) {
  const memberId = id(fd);
  const active = fd.get("active") === "1";
  await run("/portal/roster", active ? `m-${memberId}` : undefined, async () => {
    const ctx = await requireRole(canManageRoster);
    const m = await prisma.rosterMember.findFirst({ where: { id: memberId, lodgeId: ctx.lodgeId } });
    if (!m) throw new RecordError("That brother is no longer on the roster.");
    if (m.active === active) return { ok: `${m.name}: no changes.` };
    await prisma.rosterMember.update({ where: { id: m.id }, data: { active } });
    await logContentChange({
      ctx, action: active ? "reactivate" : "deactivate", targetType: "roster", targetId: m.id,
      summary: `${active ? "Reactivated" : "Deactivated"} ${m.name}`,
    });
    revalidatePath("/portal/roster");
    revalidatePath("/portal/dues");
    return {
      ok: active
        ? `${m.name} is active again.`
        : `${m.name} deactivated. He is listed under “Show inactive”.`,
    };
  });
}

export async function deleteRosterMember(fd: FormData) {
  await run("/portal/roster", undefined, async () => {
    const ctx = await requireRole(canManageRoster);
    const m = await prisma.rosterMember.findFirst({
      where: { id: id(fd), lodgeId: ctx.lodgeId },
      include: { _count: { select: { charges: true } } },
    });
    if (!m) throw new RecordError("That brother is no longer on the roster.");
    const blocker = rosterDeleteBlocker({ charges: m._count.charges });
    if (blocker) throw new RecordError(blocker);
    const { _count, ...row } = m;
    void _count;
    await prisma.rosterMember.delete({ where: { id: m.id } });
    await logContentChange({
      ctx, action: "delete", targetType: "roster", targetId: m.id,
      summary: `Deleted roster entry ${m.name}`, before: row,
    });
    revalidatePath("/portal/roster");
    return { ok: `${m.name} deleted from the roster. His sign-in (if any) is unchanged.` };
  });
}

/* ------------------------------- Pipeline ----------------------------- */

const STAGE_DATE: Record<string, "petitionAt" | "eaAt" | "fcAt" | "mmAt"> = {
  petition: "petitionAt", ea: "eaAt", fc: "fcAt", mm: "mmAt",
};

export async function savePipelinePerson(fd: FormData) {
  const pid = id(fd);
  await run("/portal/pipeline", `p-${pid}`, async () => {
    const ctx = await requireRole(canManagePipeline);
    const p = await prisma.pipelinePerson.findFirst({ where: { id: pid, lodgeId: ctx.lodgeId } });
    if (!p) throw new RecordError("That person is no longer in the pipeline.");
    const data: Record<string, unknown> = {
      name: requiredText(fd.get("name"), "Name", 120),
      email: optionalEmail(fd.get("email")),
      phone: optionalPhone(fd.get("phone")),
      mentorName: optionalText(fd.get("mentorName"), 120),
      notes: optionalText(fd.get("notes"), 4000),
      stage: oneOf(fd.get("stage"), PIPELINE_STAGES, "Stage"),
    };
    for (const [label, key] of [["Petition date", "petitionAt"], ["EA date", "eaAt"], ["FC date", "fcAt"], ["MM date", "mmAt"]] as const) {
      const d = parseDateInput(fd.get(key), label);
      if (!sameDay(d, p[key])) data[key] = d;
    }
    if (data.stage === "mm" && p.stage !== "mm") {
      throw new RecordError("Use “Update stage” to raise a brother to MM so he is added to the roster.");
    }
    const changed = Object.keys(data).filter(
      (k) => String((p as Record<string, unknown>)[k] ?? "") !== String(data[k] ?? ""),
    );
    if (changed.length === 0) return { ok: `${p.name}: no changes.` };
    // Fill in today's date for a newly reached milestone when none was given.
    const stageKey = STAGE_DATE[String(data.stage)];
    if (stageKey && data.stage !== p.stage && !(stageKey in data) && !p[stageKey]) data[stageKey] = new Date();
    await prisma.pipelinePerson.update({ where: { id: p.id }, data });
    await logContentChange({
      ctx, action: "update", targetType: "pipeline", targetId: p.id,
      summary: `Edited pipeline: ${String(data.name)} (${changed.join(", ")})`,
      before: pick(p, changed), after: pick(data, changed),
    });
    revalidatePath("/portal/pipeline");
    revalidatePath("/portal");
    return { ok: `${String(data.name)} saved.` };
  });
}

export async function deletePipelinePerson(fd: FormData) {
  await run("/portal/pipeline", undefined, async () => {
    const ctx = await requireRole(canManagePipeline);
    const p = await prisma.pipelinePerson.findFirst({ where: { id: id(fd), lodgeId: ctx.lodgeId } });
    if (!p) throw new RecordError("That person is no longer in the pipeline.");
    await prisma.pipelinePerson.delete({ where: { id: p.id } });
    await logContentChange({
      ctx, action: "delete", targetType: "pipeline", targetId: p.id,
      summary: `Deleted pipeline entry ${p.name}`, before: p,
    });
    revalidatePath("/portal/pipeline");
    revalidatePath("/portal");
    return {
      ok: `${p.name} removed from the pipeline.${p.rosterMemberId ? " His roster entry is unchanged." : ""}`,
    };
  });
}

/* --------------------------------- Chat ------------------------------- */

export async function deleteChatMessage(fd: FormData) {
  const slug = String(fd.get("slug") || "").replace(/[^a-z0-9_-]/gi, "");
  await run(`/portal/chat/${slug}`, undefined, async () => {
    const ctx = await requirePortalUser();
    const msg = await prisma.chatMessage.findFirst({
      where: { id: id(fd), lodgeId: ctx.lodgeId },
      include: { channel: true },
    });
    if (!msg) throw new RecordError("That message is already gone.");
    if (!canDeleteChatMessage({ email: ctx.email, role: ctx.role }, msg)) {
      throw new RecordError("Only the author or an admin can delete a message.");
    }
    await prisma.chatMessage.delete({ where: { id: msg.id } });
    await logContentChange({
      ctx, action: "delete", targetType: "chat", targetId: msg.id,
      // The message text is not kept in the log.
      summary: `Deleted a message by ${msg.authorLabel} in ${msg.channel.name} (${msg.createdAt.toISOString()})`,
    });
    revalidatePath("/portal/chat");
    revalidatePath(`/portal/chat/${msg.channel.slug}`);
    return { ok: "Message deleted." };
  });
}

/* -------------------------------- helpers ----------------------------- */

function pick(obj: unknown, keys: string[]) {
  const o = obj as Record<string, unknown>;
  return Object.fromEntries(keys.map((k) => [k, o[k] ?? null]));
}

/* ------------------------------ Dues voids ----------------------------- */

function money(cents: number) {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/** Void a dues charge: kept for the record, excluded from balances. Never deleted. */
export async function voidDuesCharge(fd: FormData) {
  const chargeId = id(fd);
  await run("/portal/dues", `c-${chargeId}`, async () => {
    const ctx = await requireRole(canManageDues);
    const c = await prisma.duesCharge.findFirst({
      where: { id: chargeId, lodgeId: ctx.lodgeId },
      include: { member: true, year: true, payments: true },
    });
    if (!c) throw new RecordError("That charge no longer exists.");
    const paidCents = netPaidCents(c.payments);
    const blocker = chargeVoidBlocker({ status: c.status, voidedAt: c.voidedAt, paidCents });
    if (blocker) throw new RecordError(blocker);
    const reason = voidReason(fd.get("reason"));
    const now = new Date();
    const updated = await prisma.duesCharge.update({
      where: { id: c.id },
      data: { status: "void", voidedAt: now, voidedBy: ctx.email, voidReason: reason, voidPrevStatus: c.status },
    });
    await logContentChange({
      ctx, action: "void", targetType: "dues", targetId: c.id,
      summary: `Voided ${c.year.year} dues for ${c.member.name} (${money(c.amountCents)}): ${reason}`,
      before: { status: c.status, amountCents: c.amountCents, member: c.member.name, year: c.year.year },
      after: { status: updated.status, voidedAt: now, voidedBy: ctx.email, voidReason: reason },
    });
    revalidatePath("/portal/dues");
    return { ok: `${c.year.year} dues for ${c.member.name} voided. It no longer counts toward balances.`, anchor: "voided" };
  });
}

/** Undo a void. The void stays in the change log. */
export async function restoreDuesCharge(fd: FormData) {
  const chargeId = id(fd);
  await run("/portal/dues", `c-${chargeId}`, async () => {
    const ctx = await requireRole(canManageDues);
    const c = await prisma.duesCharge.findFirst({
      where: { id: chargeId, lodgeId: ctx.lodgeId },
      include: { member: true, year: true, payments: true },
    });
    if (!c) throw new RecordError("That charge no longer exists.");
    if (!isVoidCharge(c)) throw new RecordError("That charge isn't void.");
    const paidCents = netPaidCents(c.payments);
    const prev = c.voidPrevStatus === "waived" || c.voidPrevStatus === "npd"
      ? c.voidPrevStatus
      : statusFromPayments(c.amountCents, paidCents);
    await prisma.duesCharge.update({
      where: { id: c.id },
      data: { status: prev, voidedAt: null, voidedBy: null, voidReason: null, voidPrevStatus: null },
    });
    await logContentChange({
      ctx, action: "unvoid", targetType: "dues", targetId: c.id,
      summary: `Undid void of ${c.year.year} dues for ${c.member.name}`,
      before: { status: c.status, voidedAt: c.voidedAt, voidedBy: c.voidedBy, voidReason: c.voidReason },
      after: { status: prev },
    });
    revalidatePath("/portal/dues");
    return { ok: `Void undone. ${c.year.year} dues for ${c.member.name} count toward balances again.` };
  });
}

/* ----------------------------- Custom pages ---------------------------- */

const PAGES_BASE = "/portal/site";

function revalidatePages(slug?: string) {
  revalidatePath("/", "layout");
  revalidatePath(PAGES_BASE);
  revalidatePath(SITE_BUILDER_PATH);
  if (slug) revalidatePath(`/p/${slug}`);
}

function pagesBase(fd: FormData) {
  return builderReturnBase(fd.get("returnTo"));
}

async function customPages(lodgeId: string) {
  return prisma.contentPage.findMany({
    where: { lodgeId, custom: true },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
  });
}

function pageFields(fd: FormData) {
  const title = sanitizePlainText(String(fd.get("title") || ""), TITLE_MAX);
  if (!title) throw new RecordError("A page title is required.");
  const body = sanitizeMultiline(String(fd.get("body") || ""), BODY_MAX);
  const slug = customPageSlug(fd.get("slug"), title);
  return { title, body, slug, published: fd.get("published") === "on" };
}

export async function addCustomPage(fd: FormData) {
  const base = pagesBase(fd);
  const onBuilder = base === SITE_BUILDER_PATH;
  await run(base, onBuilder ? undefined : "custom-pages", async () => {
    const ctx = await requireRole(isOfficer);
    const f = pageFields(fd);
    const existing = await customPages(ctx.lodgeId);
    if (existing.length >= CUSTOM_PAGE_MAX) {
      throw new RecordError(`A lodge can have up to ${CUSTOM_PAGE_MAX} custom pages.`);
    }
    const clash = await prisma.contentPage.findUnique({
      where: { lodgeId_slug: { lodgeId: ctx.lodgeId, slug: f.slug } },
    });
    if (clash) throw new RecordError(`A page already uses the address /p/${f.slug}.`);
    const last = existing.at(-1)?.sortOrder ?? 0;
    const row = await prisma.contentPage.create({
      data: { lodgeId: ctx.lodgeId, custom: true, sortOrder: last + 10, ...f },
    });
    await logContentChange({
      ctx, action: "create", targetType: "page", targetId: row.id,
      summary: `Added custom page “${row.title}” (/p/${row.slug})${row.published ? "" : " (hidden)"}`,
      after: { slug: row.slug, title: row.title, published: row.published },
    });
    revalidatePages(row.slug);
    return {
      ok: `“${row.title}” added${row.published ? ` at /p/${row.slug}` : " as a hidden page"}.`,
      anchor: onBuilder ? undefined : `cp-${row.id}`,
      extra: onBuilder ? customPageQuery(row.id) : undefined,
    };
  }, onBuilder ? { extra: { page: "home" } } : undefined);
}

export async function saveCustomPage(fd: FormData) {
  const pageId = id(fd);
  const base = pagesBase(fd);
  const onBuilder = base === SITE_BUILDER_PATH;
  await run(base, onBuilder ? undefined : `cp-${pageId}`, async () => {
    const ctx = await requireRole(isOfficer);
    const p = await prisma.contentPage.findFirst({ where: { id: pageId, lodgeId: ctx.lodgeId, custom: true } });
    if (!p) throw new RecordError("That page no longer exists.");
    const f = pageFields(fd);
    if (f.slug !== p.slug) {
      const clash = await prisma.contentPage.findUnique({
        where: { lodgeId_slug: { lodgeId: ctx.lodgeId, slug: f.slug } },
      });
      if (clash) throw new RecordError(`A page already uses the address /p/${f.slug}.`);
    }
    if (f.title === p.title && f.body === p.body && f.slug === p.slug && f.published === p.published) {
      return { ok: `“${p.title}”: no changes.`, extra: onBuilder ? customPageQuery(p.id) : undefined };
    }
    await prisma.contentPage.update({ where: { id: p.id }, data: f });
    await logContentChange({
      ctx, action: "update", targetType: "page", targetId: p.id,
      summary: `Edited custom page “${f.title}”${f.slug !== p.slug ? ` (address /p/${p.slug} → /p/${f.slug})` : ""}`,
      before: { slug: p.slug, title: p.title, body: p.body, published: p.published },
      after: f,
    });
    revalidatePages(p.slug);
    if (f.slug !== p.slug) revalidatePath(`/p/${f.slug}`);
    return {
      ok: `“${f.title}” saved.${f.published ? "" : " It is hidden from the public site."}`,
      extra: onBuilder ? customPageQuery(p.id) : undefined,
    };
  }, onBuilder ? { extra: customPageQuery(pageId) } : undefined);
}

export async function setCustomPageVisible(fd: FormData) {
  const pageId = id(fd);
  await run(PAGES_BASE, `cp-${pageId}`, async () => {
    const ctx = await requireRole(isOfficer);
    const p = await prisma.contentPage.findFirst({ where: { id: pageId, lodgeId: ctx.lodgeId, custom: true } });
    if (!p) throw new RecordError("That page no longer exists.");
    const published = fd.get("published") === "1";
    if (published === p.published) return { ok: `“${p.title}” is already ${published ? "visible" : "hidden"}.` };
    await prisma.contentPage.update({ where: { id: p.id }, data: { published } });
    await logContentChange({
      ctx, action: published ? "show" : "hide", targetType: "page", targetId: p.id,
      summary: `${published ? "Showed" : "Hid"} custom page “${p.title}”`,
      before: { published: p.published }, after: { published },
    });
    revalidatePages(p.slug);
    return {
      ok: published
        ? `“${p.title}” is visible at /p/${p.slug}.`
        : `“${p.title}” is hidden. Only officers can open it now.`,
    };
  });
}

export async function moveCustomPage(fd: FormData) {
  const pageId = id(fd);
  await run(PAGES_BASE, `cp-${pageId}`, async () => {
    const ctx = await requireRole(isOfficer);
    const dir = fd.get("dir") === "up" ? "up" : "down";
    const pages = await customPages(ctx.lodgeId);
    const order = movePage(pages.map((p) => p.id), pageId, dir);
    const moved = pages.find((p) => p.id === pageId)!;
    if (order.join() === pages.map((p) => p.id).join()) {
      return { ok: `“${moved.title}” is already ${dir === "up" ? "first" : "last"}.` };
    }
    await prisma.$transaction(
      order.map((pid, i) => prisma.contentPage.update({ where: { id: pid }, data: { sortOrder: (i + 1) * 10 } })),
    );
    await logContentChange({
      ctx, action: "reorder", targetType: "page", targetId: pageId,
      summary: `Moved custom page “${moved.title}” ${dir}`,
      before: { order: pages.map((p) => p.slug) },
      after: { order: order.map((pid) => pages.find((p) => p.id === pid)!.slug) },
    });
    revalidatePages();
    return { ok: `“${moved.title}” moved ${dir}.` };
  });
}

/** Delete a custom page. The full title/body is kept in the change log. */
export async function deleteCustomPage(fd: FormData) {
  const pageId = id(fd);
  const base = pagesBase(fd);
  const onBuilder = base === SITE_BUILDER_PATH;
  await run(base, onBuilder ? undefined : "custom-pages", async () => {
    const ctx = await requireRole(isOfficer);
    const p = await prisma.contentPage.findFirst({ where: { id: pageId, lodgeId: ctx.lodgeId, custom: true } });
    if (!p) throw new RecordError("That page no longer exists.");
    await prisma.contentPage.delete({ where: { id: p.id } });
    await logContentChange({
      ctx, action: "delete", targetType: "page", targetId: p.id,
      summary: `Deleted custom page “${p.title}” (/p/${p.slug})`,
      before: { slug: p.slug, title: p.title, body: p.body, published: p.published, sortOrder: p.sortOrder },
    });
    revalidatePages(p.slug);
    return {
      ok: `“${p.title}” deleted. Its text is kept in the change log.`,
      extra: onBuilder ? { page: "home" } : undefined,
    };
  }, onBuilder ? { extra: customPageQuery(pageId) } : undefined);
}

/* ---------------------- Dues refunds and corrections ---------------------- */
/* Ledger entries only. Nothing here talks to Stripe or any payment processor. */

async function ledgerCharge(ctx: Ctx, chargeId: string) {
  const c = await prisma.duesCharge.findFirst({
    where: { id: chargeId, lodgeId: ctx.lodgeId },
    include: { member: true, year: true, payments: { orderBy: { paidAt: "asc" } } },
  });
  if (!c) throw new RecordError("That charge no longer exists.");
  return c;
}

/** Recompute open/partial/paid from the net ledger (void, waived, npd are left alone). */
async function refreshChargeStatus(chargeId: string) {
  const c = await prisma.duesCharge.findUnique({ where: { id: chargeId }, include: { payments: true } });
  if (!c || !["open", "partial", "paid"].includes(c.status)) return c?.status;
  const status = statusFromPayments(c.amountCents, netPaidCents(c.payments));
  if (status !== c.status) await prisma.duesCharge.update({ where: { id: c.id }, data: { status } });
  return status;
}

/** Record money returned to a brother as a negative ledger entry. */
export async function recordDuesRefund(fd: FormData) {
  const chargeId = String(fd.get("chargeId") || "");
  await run("/portal/dues", `c-${chargeId}`, async () => {
    const ctx = await requireRole(canManageDues);
    const c = await ledgerCharge(ctx, chargeId);
    if (isVoidCharge(c)) throw new RecordError("That charge is void. Undo the void first.");
    const net = netPaidCents(c.payments);
    if (net <= 0) throw new RecordError("Nothing has been paid on this charge, so there is nothing to refund.");
    const cents = refundCents(fd.get("amount"), net);
    const reason = voidReason(fd.get("reason"), "the refund");
    const method = oneOf(String(fd.get("method") || "check"), REFUND_METHODS, "Method");
    const reference = optionalText(fd.get("reference"), 120);
    const entry = await prisma.duesPayment.create({
      data: {
        lodgeId: ctx.lodgeId, chargeId: c.id, amountCents: -cents, method, reference,
        kind: "refund", reason, recordedBy: ctx.email,
      },
    });
    const status = await refreshChargeStatus(c.id);
    await logContentChange({
      ctx, action: "refund", targetType: "dues", targetId: c.id,
      summary: `Recorded ${money(cents)} refund on ${c.year.year} dues for ${c.member.name}: ${reason}`,
      before: { netPaidCents: net, status: c.status },
      after: { entryId: entry.id, refundCents: cents, method, reference, netPaidCents: net - cents, status },
    });
    revalidatePath("/portal/dues");
    return { ok: `${money(cents)} refund recorded for ${c.member.name}. No money was moved; pay it back by ${method} outside LodgeWare.` };
  });
}

/** Correction: mark a payment or refund entry as entered in error (kept, no longer counted). */
export async function markLedgerEntryInError(fd: FormData) {
  const chargeId = String(fd.get("chargeId") || "");
  await run("/portal/dues", `c-${chargeId}`, async () => {
    const ctx = await requireRole(canManageDues);
    const c = await ledgerCharge(ctx, chargeId);
    const entryId = String(fd.get("entryId") || "");
    const blocker = ledgerToggleBlocker(c.payments, entryId, true);
    if (blocker) throw new RecordError(blocker);
    const e = c.payments.find((x) => x.id === entryId)!;
    const reason = voidReason(fd.get("reason"), "the correction");
    const now = new Date();
    await prisma.duesPayment.update({
      where: { id: e.id },
      data: { voidedAt: now, voidedBy: ctx.email, voidReason: reason },
    });
    const status = await refreshChargeStatus(c.id);
    const label = e.kind === "refund" ? "refund" : "payment";
    await logContentChange({
      ctx, action: "correct", targetType: "dues", targetId: c.id,
      summary: `Marked ${money(Math.abs(e.amountCents))} ${label} on ${c.year.year} dues for ${c.member.name} as entered in error: ${reason}`,
      before: { entryId: e.id, kind: e.kind, amountCents: e.amountCents, method: e.method, reference: e.reference, status: c.status },
      after: { voidedAt: now, voidedBy: ctx.email, voidReason: reason, status },
    });
    revalidatePath("/portal/dues");
    return { ok: `The ${money(Math.abs(e.amountCents))} ${label} no longer counts. It stays in the ledger, crossed out.` };
  });
}

/** Undo a correction. The correction itself stays in the change log. */
export async function undoLedgerCorrection(fd: FormData) {
  const chargeId = String(fd.get("chargeId") || "");
  await run("/portal/dues", `c-${chargeId}`, async () => {
    const ctx = await requireRole(canManageDues);
    const c = await ledgerCharge(ctx, chargeId);
    if (isVoidCharge(c)) throw new RecordError("That charge is void. Undo the void first.");
    const entryId = String(fd.get("entryId") || "");
    const blocker = ledgerToggleBlocker(c.payments, entryId, false);
    if (blocker) throw new RecordError(blocker);
    const e = c.payments.find((x) => x.id === entryId)!;
    await prisma.duesPayment.update({
      where: { id: e.id },
      data: { voidedAt: null, voidedBy: null, voidReason: null },
    });
    const status = await refreshChargeStatus(c.id);
    const label = e.kind === "refund" ? "refund" : "payment";
    await logContentChange({
      ctx, action: "uncorrect", targetType: "dues", targetId: c.id,
      summary: `Undid correction of ${money(Math.abs(e.amountCents))} ${label} on ${c.year.year} dues for ${c.member.name}`,
      before: { entryId: e.id, voidedAt: e.voidedAt, voidedBy: e.voidedBy, voidReason: e.voidReason, status: c.status },
      after: { voidedAt: null, status },
    });
    revalidatePath("/portal/dues");
    return { ok: `The ${money(Math.abs(e.amountCents))} ${label} counts again.` };
  });
}
