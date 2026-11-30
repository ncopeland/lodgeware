"use server";

import { netPaidCents, statusFromPayments } from "@/lib/record-rules";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import {
  canManageCalendar,
  canManageDues,
  canManageOfficers,
  canManagePipeline,
  canManageRoster,
  canManageTasks,
  canPostAnnouncements,
  canPostChat,
  canAccessOfficerChat,
  canWriteMinutes,
  canManageDocuments,
  canModerateAsWmOrAdmin,
  identityChangeAllowed,
  identityToStore,
  isOfficer,
  normalizeLodgeName,
  normalizeRole,
  TASK_ASSIGNEE_ROLES,
} from "@/lib/roles";
import { getIntegrations } from "@/lib/tenant";
import { canLocallyEdit } from "@/lib/source-of-truth";
import { ensureDefaultChatChannels } from "@/lib/chat";
import { writeFile, mkdir } from "fs/promises";
import path from "path";

async function requireUser() {
  const session = await getSession();
  if (!session?.user?.email) throw new Error("Unauthorized");
  return session;
}

export async function createAnnouncement(formData: FormData) {
  const session = await requireUser();
  if (!canPostAnnouncements(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const title = String(formData.get("title") || "").trim();
  const body = String(formData.get("body") || "").trim();
  const pinned = formData.get("pinned") === "on";
  if (!title || !body) throw new Error("Title and body required");

  const author = await prisma.user.findUnique({
    where: {
      lodgeId_email: { lodgeId: lodge.id, email: session.user.email!.toLowerCase() },
    },
  });

  await prisma.announcement.create({
    data: {
      lodgeId: lodge.id,
      authorId: author?.id,
      title,
      body,
      pinned,
    },
  });
  revalidatePath("/portal/trestleboard");
  revalidatePath("/portal");
}

export async function updateAnnouncement(formData: FormData) {
  const session = await requireUser();
  if (!canPostAnnouncements(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const id = String(formData.get("id") || "").trim();
  const title = String(formData.get("title") || "").trim();
  const body = String(formData.get("body") || "").trim();
  const pinned = formData.get("pinned") === "on";
  if (!id || !title || !body) throw new Error("Title and body required");

  const author = await prisma.user.findUnique({
    where: {
      lodgeId_email: {
        lodgeId: lodge.id,
        email: session.user.email!.toLowerCase(),
      },
    },
  });
  if (!author) throw new Error("Forbidden");

  const post = await prisma.announcement.findFirst({
    where: { id, lodgeId: lodge.id },
  });
  if (!post) throw new Error("Not found");

  const isAuthor = post.authorId === author.id;
  if (!isAuthor && !canModerateAsWmOrAdmin(author.role)) throw new Error("Forbidden");

  await prisma.announcement.update({
    where: { id },
    data: { title, body, pinned },
  });
  revalidatePath("/portal/trestleboard");
  revalidatePath("/portal");
  const { redirect } = await import("next/navigation");
  redirect("/portal/trestleboard");
}

export async function deleteAnnouncement(formData: FormData) {
  const session = await requireUser();
  if (!canPostAnnouncements(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const id = String(formData.get("id") || "").trim();
  if (!id) throw new Error("Missing id");

  const me = await prisma.user.findUnique({
    where: {
      lodgeId_email: {
        lodgeId: lodge.id,
        email: session.user.email!.toLowerCase(),
      },
    },
  });
  if (!me) throw new Error("Forbidden");

  const post = await prisma.announcement.findFirst({
    where: { id, lodgeId: lodge.id },
  });
  if (!post) throw new Error("Not found");

  const isAuthor = post.authorId === me.id;
  if (!isAuthor && !canModerateAsWmOrAdmin(me.role)) throw new Error("Forbidden");

  await prisma.announcement.delete({ where: { id } });
  revalidatePath("/portal/trestleboard");
  revalidatePath("/portal");
}

export async function createEvent(formData: FormData) {
  const session = await requireUser();
  if (!canManageCalendar(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const title = String(formData.get("title") || "").trim();
  const kind = String(formData.get("kind") || "stated");
  const startsAt = new Date(String(formData.get("startsAt")));
  const description = String(formData.get("description") || "") || null;
  const location = String(formData.get("location") || "") || null;
  if (!title || Number.isNaN(startsAt.getTime())) throw new Error("Invalid event");

  const author = await prisma.user.findUnique({
    where: {
      lodgeId_email: { lodgeId: lodge.id, email: session.user.email!.toLowerCase() },
    },
  });

  await prisma.event.create({
    data: {
      lodgeId: lodge.id,
      authorId: author?.id,
      title,
      kind,
      startsAt,
      description,
      location,
      isPublic: String(formData.get("isPublic") || "") === "on",
    },
  });
  revalidatePath("/portal/calendar");
  revalidatePath("/portal");
  revalidatePath("/calendar");
}

export async function uploadMinutes(formData: FormData) {
  const session = await requireUser();
  if (!canWriteMinutes(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const title = String(formData.get("title") || "").trim();
  const kind = String(formData.get("kind") || "stated");
  const meetingDate = new Date(String(formData.get("meetingDate")));
  const summary = String(formData.get("summary") || "") || null;
  const file = formData.get("file") as File | null;
  if (!title || Number.isNaN(meetingDate.getTime())) {
    throw new Error("Title and meeting date required");
  }

  let fileName: string | undefined;
  let filePath: string | undefined;
  if (file && file.size > 0) {
    const uploadRoot = process.env.UPLOAD_DIR || "./uploads";
    const dir = path.join(uploadRoot, "minutes");
    await mkdir(dir, { recursive: true });
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    fileName = `${Date.now()}-${safe}`;
    filePath = path.join(dir, fileName);
    const buf = Buffer.from(await file.arrayBuffer());
    await writeFile(filePath, buf);
  }

  const author = await prisma.user.findUnique({
    where: {
      lodgeId_email: { lodgeId: lodge.id, email: session.user.email!.toLowerCase() },
    },
  });

  await prisma.minutesDoc.create({
    data: {
      lodgeId: lodge.id,
      authorId: author?.id,
      title,
      kind,
      meetingDate,
      summary,
      fileName: file?.name,
      filePath,
    },
  });
  revalidatePath("/portal/minutes");
  revalidatePath("/portal");
}

export async function uploadLodgeDocument(formData: FormData) {
  const session = await requireUser();
  if (!canManageDocuments(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const title = String(formData.get("title") || "").trim();
  const kind = String(formData.get("kind") || "bylaws");
  const description = String(formData.get("description") || "").trim() || null;
  const effectiveRaw = String(formData.get("effectiveAt") || "");
  const effectiveAt = effectiveRaw ? new Date(effectiveRaw) : null;
  const file = formData.get("file") as File | null;
  if (!title) throw new Error("Title required");
  if (!file || file.size <= 0) throw new Error("PDF required");
  if (file.size > 25 * 1024 * 1024) throw new Error("File too large (25 MB max)");

  const uploadRoot = process.env.UPLOAD_DIR || "./uploads";
  const dir = path.join(uploadRoot, "documents", lodge.slug);
  await mkdir(dir, { recursive: true });
  const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const storedName = `${Date.now()}-${safe}`;
  const filePath = path.join(dir, storedName);
  await writeFile(filePath, Buffer.from(await file.arrayBuffer()));

  const author = await prisma.user.findUnique({
    where: {
      lodgeId_email: { lodgeId: lodge.id, email: session.user.email!.toLowerCase() },
    },
  });

  await prisma.$transaction([
    prisma.lodgeDocument.updateMany({
      where: { lodgeId: lodge.id, kind, current: true },
      data: { current: false },
    }),
    prisma.lodgeDocument.create({
      data: {
        lodgeId: lodge.id,
        authorId: author?.id,
        kind,
        title,
        description,
        fileName: file.name,
        storedName,
        filePath,
        effectiveAt:
          effectiveAt && !Number.isNaN(effectiveAt.getTime())
            ? effectiveAt
            : null,
        current: true,
      },
    }),
  ]);

  revalidatePath("/portal/bylaws");
  revalidatePath("/portal");
}

export async function updateOfficer(formData: FormData) {
  const session = await requireUser();
  if (!canManageOfficers(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const id = String(formData.get("id") || "");
  const holderName = String(formData.get("holderName") || "").trim() || null;
  const holderEmail = String(formData.get("holderEmail") || "").trim() || null;
  const handoffNotes = String(formData.get("handoffNotes") || "").trim() || null;
  const seat = await prisma.officerSeat.findFirst({
    where: { id, lodgeId: lodge.id },
  });
  if (!seat) throw new Error("Not found");
  await prisma.officerSeat.update({
    where: { id: seat.id },
    data: { holderName, holderEmail, handoffNotes },
  });
  revalidatePath("/portal/officers");
}

export async function upsertRosterMember(formData: FormData) {
  const session = await requireUser();
  if (!canManageRoster(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim() || null;
  const phone = String(formData.get("phone") || "").trim() || null;
  const notes = String(formData.get("notes") || "").trim() || null;
  const status = String(formData.get("status") || "").trim() || null;
  const roleRaw = String(formData.get("role") || "").trim();
  const lodgeField = formData.get("lodgeName");
  if (!name) throw new Error("Name required");
  const normalizedEmail = email?.toLowerCase() || null;
  await prisma.rosterMember.create({
    data: {
      lodgeId: lodge.id,
      name,
      email: normalizedEmail,
      phone,
      notes,
      status,
      source: "local",
    },
  });
  if (normalizedEmail) {
    const { ensureRosterUser } = await import("@/lib/roster-users");
    await ensureRosterUser({
      lodgeId: lodge.id,
      email: normalizedEmail,
      name,
    });
    await applyExplicitIdentity({
      lodgeId: lodge.id,
      email: normalizedEmail,
      editorRole: session.user.role,
      roleRaw,
      lodgeField,
    });
  }
  revalidatePath("/portal/roster");
}

/** Set role and lodge on an existing roster login. Empty role leaves the seat/default login. */
async function applyExplicitIdentity(opts: {
  lodgeId: string;
  email: string;
  editorRole?: string | null;
  roleRaw: string;
  lodgeField: FormDataEntryValue | null;
}) {
  const lodgeTouched = typeof opts.lodgeField === "string" && opts.lodgeField.trim() !== "";
  if (!opts.roleRaw && !lodgeTouched) return;
  const existing = await prisma.user.findUnique({
    where: { lodgeId_email: { lodgeId: opts.lodgeId, email: opts.email } },
  });
  if (!existing) return;
  const data: { role?: string; lodgeName?: string | null } = {};
  if (opts.roleRaw) {
    const stored = identityToStore({ role: opts.roleRaw, lodgeName: null });
    if (
      !identityChangeAllowed({
        editorRole: opts.editorRole,
        existingRole: existing.role,
        nextRole: stored.role,
      })
    ) {
      throw new Error("Only an admin can assign the admin or webmaster login.");
    }
    data.role = stored.role;
  }
  if (lodgeTouched) {
    data.lodgeName = normalizeLodgeName(String(opts.lodgeField));
  }
  await prisma.user.update({ where: { id: existing.id }, data });
}

export async function savePortalIdentity(formData: FormData) {
  const session = await requireUser();
  if (!canManageRoster(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const name = String(formData.get("name") || "").trim();
  const roleRaw = String(formData.get("role") || "").trim();
  if (!email) throw new Error("Email required");
  const brothers = await prisma.rosterMember.findMany({
    where: { lodgeId: lodge.id, NOT: { email: null } },
    select: { email: true, name: true },
  });
  const roster = brothers.find((row) => row.email?.trim().toLowerCase() === email);
  if (!roster) throw new Error("No roster brother with that email");
  const stored = identityToStore({
    role: roleRaw,
    lodgeName: String(formData.get("lodgeName") || ""),
  });
  const existing = await prisma.user.findUnique({
    where: { lodgeId_email: { lodgeId: lodge.id, email } },
  });
  if (
    !identityChangeAllowed({
      editorRole: session.user.role,
      existingRole: existing?.role,
      nextRole: stored.role,
    })
  ) {
    throw new Error("Only an admin can assign the admin or webmaster login.");
  }
  if (!existing) {
    await prisma.user.create({
      data: {
        lodgeId: lodge.id,
        email,
        name: name || roster.name || email.split("@")[0],
        role: stored.role,
        lodgeName: stored.lodgeName,
        active: true,
      },
    });
  } else {
    await prisma.user.update({
      where: { id: existing.id },
      data: { role: stored.role, lodgeName: stored.lodgeName },
    });
  }
  revalidatePath("/portal/roster");
  revalidatePath("/portal");
}

export async function sendRosterPasswordReset(formData: FormData) {
  const session = await requireUser();
  if (!canManageRoster(session.user.role) && !isOfficer(session.user.role)) {
    throw new Error("Forbidden");
  }
  const lodge = await getLodge();
  const memberId = String(formData.get("memberId") || "");
  const member = await prisma.rosterMember.findFirst({
    where: { id: memberId, lodgeId: lodge.id, active: true },
  });
  if (!member?.email) throw new Error("Member has no email");
  const { issuePasswordReset } = await import("@/lib/password-reset");
  const result = await issuePasswordReset({
    email: member.email,
    name: member.name,
    requestedBy: session.user.email,
  });
  if (!result.ok) throw new Error(result.error);
  const { redirect } = await import("next/navigation");
  redirect("/portal/roster?sent=1");
}

export async function sendAllRosterPasswordResets() {
  const session = await requireUser();
  if (!canManageRoster(session.user.role) && !isOfficer(session.user.role)) {
    throw new Error("Forbidden");
  }
  const lodge = await getLodge();
  const members = await prisma.rosterMember.findMany({
    where: { lodgeId: lodge.id, active: true, NOT: { email: null } },
  });
  const { issuePasswordReset } = await import("@/lib/password-reset");
  let sent = 0;
  const failures: string[] = [];
  for (const m of members) {
    if (!m.email) continue;
    const result = await issuePasswordReset({
      email: m.email,
      name: m.name,
      requestedBy: session.user.email,
    });
    if (result.ok) sent += 1;
    else failures.push(`${m.email}: ${result.error}`);
  }
  const { redirect } = await import("next/navigation");
  if (failures.length && !sent) {
    redirect(
      `/portal/roster?err=${encodeURIComponent(failures[0].slice(0, 180))}`,
    );
  }
  if (failures.length) {
    redirect(
      `/portal/roster?sent=${sent}&err=${encodeURIComponent(`${failures.length} failed — ${failures[0]}`.slice(0, 180))}`,
    );
  }
  redirect(`/portal/roster?sent=${sent}`);
}

export async function createDuesYear(formData: FormData) {
  const session = await requireUser();
  if (!canManageDues(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const year = Number(formData.get("year"));
  const amountCents = Math.round(Number(formData.get("amount")) * 100);
  const glPerCapitaCents = Math.round(Number(formData.get("glPerCapita") || 0) * 100);
  if (!year || !amountCents) throw new Error("Year and amount required");
  await prisma.duesYear.upsert({
    where: { lodgeId_year: { lodgeId: lodge.id, year } },
    create: { lodgeId: lodge.id, year, amountCents, glPerCapitaCents },
    update: { amountCents, glPerCapitaCents },
  });
  revalidatePath("/portal/dues");
}

export async function generateDuesCharges(formData: FormData) {
  const session = await requireUser();
  if (!canManageDues(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const year = Number(formData.get("year"));
  const duesYear = await prisma.duesYear.findUnique({
    where: { lodgeId_year: { lodgeId: lodge.id, year } },
  });
  if (!duesYear) throw new Error("Create dues year first");
  const members = await prisma.rosterMember.findMany({
    where: { lodgeId: lodge.id, active: true },
  });
  for (const m of members) {
    await prisma.duesCharge.upsert({
      where: {
        memberId_duesYearId: { memberId: m.id, duesYearId: duesYear.id },
      },
      create: {
        lodgeId: lodge.id,
        memberId: m.id,
        duesYearId: duesYear.id,
        amountCents: duesYear.amountCents,
        status: "open",
      },
      update: {},
    });
  }
  revalidatePath("/portal/dues");
}

export async function recordDuesPayment(formData: FormData) {
  const session = await requireUser();
  if (!canManageDues(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const chargeId = String(formData.get("chargeId") || "");
  const amountCents = Math.round(Number(formData.get("amount")) * 100);
  const method = String(formData.get("method") || "cash");
  const reference = String(formData.get("reference") || "").trim() || null;
  if (!chargeId || !amountCents) throw new Error("Charge and amount required");
  if (!Number.isFinite(amountCents) || amountCents <= 0) {
    throw new Error("Payments must be more than $0. Use Refund or correct for money returned.");
  }

  const charge = await prisma.duesCharge.findFirst({
    where: { id: chargeId, lodgeId: lodge.id },
  });
  if (!charge) throw new Error("Not found");
  if (charge.status === "void" || charge.voidedAt) {
    throw new Error("That charge is void. Undo the void before recording a payment.");
  }

  await prisma.duesPayment.create({
    data: {
      lodgeId: lodge.id,
      chargeId: charge.id,
      amountCents,
      method,
      reference,
      recordedBy: session.user.email ?? undefined,
    },
  });
  if (charge) {
    const all = await prisma.duesPayment.findMany({ where: { chargeId } });
    const status = statusFromPayments(charge.amountCents, netPaidCents(all));
    await prisma.duesCharge.update({
      where: { id: chargeId },
      data: { status },
    });
  }
  revalidatePath("/portal/dues");
}

export async function recordGlRemittance(formData: FormData) {
  const session = await requireUser();
  if (!canManageDues(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const label = String(formData.get("label") || "").trim();
  const amountCents = Math.round(Number(formData.get("amount")) * 100);
  const year = Number(formData.get("year") || 0) || null;
  const reference = String(formData.get("reference") || "").trim() || null;
  const paidAtRaw = String(formData.get("paidAt") || "");
  if (!label || !amountCents) throw new Error("Label and amount required");
  await prisma.glRemittance.create({
    data: {
      lodgeId: lodge.id,
      label,
      amountCents,
      year: year ?? undefined,
      reference,
      paidAt: paidAtRaw ? new Date(paidAtRaw) : new Date(),
    },
  });
  revalidatePath("/portal/dues");
}

export async function upsertPipelinePerson(formData: FormData) {
  const session = await requireUser();
  if (!canManagePipeline(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  const id = String(formData.get("id") || "");
  const name = String(formData.get("name") || "").trim();
  const email = String(formData.get("email") || "").trim() || null;
  const phone = String(formData.get("phone") || "").trim() || null;
  const stage = String(formData.get("stage") || "inquiry");
  const mentorName = String(formData.get("mentorName") || "").trim() || null;
  const notes = String(formData.get("notes") || "").trim() || null;
  if (!name) throw new Error("Name required");

  const data = { name, email, phone, stage, mentorName, notes };
  if (id) {
    await prisma.pipelinePerson.update({ where: { id }, data });
  } else {
    await prisma.pipelinePerson.create({
      data: { lodgeId: lodge.id, ...data },
    });
  }
  revalidatePath("/portal/pipeline");
  revalidatePath("/portal");
}

export async function advancePipelineStage(formData: FormData) {
  const session = await requireUser();
  if (!canManagePipeline(session.user.role)) throw new Error("Forbidden");
  const id = String(formData.get("id") || "");
  const stage = String(formData.get("stage") || "");
  const now = new Date();
  const patch: Record<string, unknown> = { stage };
  if (stage === "petition") patch.petitionAt = now;
  if (stage === "ea") patch.eaAt = now;
  if (stage === "fc") patch.fcAt = now;
  if (stage === "mm") patch.mmAt = now;
  await prisma.pipelinePerson.update({ where: { id }, data: patch });

  // When raised MM, ensure roster entry
  if (stage === "mm") {
    const person = await prisma.pipelinePerson.findUnique({ where: { id } });
    if (person && !person.rosterMemberId) {
      const lodge = await getLodge();
      const member = await prisma.rosterMember.create({
        data: {
          lodgeId: lodge.id,
          name: person.name,
          email: person.email,
          phone: person.phone,
          status: "MM",
          source: "local",
        },
      });
      await prisma.pipelinePerson.update({
        where: { id },
        data: { rosterMemberId: member.id },
      });
    }
  }
  revalidatePath("/portal/pipeline");
  revalidatePath("/portal/roster");
}

export async function createLodgeTask(formData: FormData) {
  const session = await requireUser();
  if (!canManageTasks(session.user.role)) throw new Error("Forbidden");
  const integrations = getIntegrations();
  if (!canLocallyEdit(integrations, "tasks")) {
    throw new Error(
      "Tasks are Grand View SoT for this lodge — create in GV or wait for sync"
    );
  }
  const lodge = await getLodge();
  const title = String(formData.get("title") || "").trim();
  const body = String(formData.get("body") || "").trim() || null;
  const category = String(formData.get("category") || "").trim() || null;
  let assigneeRole = String(formData.get("assigneeRole") || "").trim() || null;
  if (assigneeRole) {
    const code = normalizeRole(assigneeRole);
    if (code === "officer") {
      assigneeRole = "officer";
    } else if (code && (TASK_ASSIGNEE_ROLES as readonly string[]).includes(code)) {
      assigneeRole = code;
    } else {
      throw new Error("Unknown office");
    }
  }
  const assigneeId = String(formData.get("assigneeId") || "").trim() || null;
  const dueRaw = String(formData.get("dueAt") || "").trim();
  if (!title) throw new Error("Title required");
  await prisma.lodgeTask.create({
    data: {
      lodgeId: lodge.id,
      title,
      body,
      category,
      assigneeRole,
      assigneeId: assigneeId || null,
      dueAt: dueRaw ? new Date(dueRaw) : null,
      createdBy: session.user.email ?? session.user.name ?? "officer",
      source: "local",
    },
  });
  revalidatePath("/portal/tasks");
  revalidatePath("/portal");
}

export async function updateLodgeTaskStatus(formData: FormData) {
  const session = await requireUser();
  if (!canManageTasks(session.user.role)) throw new Error("Forbidden");
  const id = String(formData.get("id") || "");
  const status = String(formData.get("status") || "open");
  await prisma.lodgeTask.update({
    where: { id },
    data: {
      status,
      completedAt: status === "done" ? new Date() : null,
    },
  });
  revalidatePath("/portal/tasks");
  revalidatePath("/portal");
}

export async function postChatMessage(formData: FormData) {
  const session = await requireUser();
  if (!canPostChat(session.user.role)) throw new Error("Forbidden");
  const lodge = await getLodge();
  await ensureDefaultChatChannels();
  const channelId = String(formData.get("channelId") || "");
  const body = String(formData.get("body") || "").trim();
  if (!channelId || !body) throw new Error("Message required");
  const channel = await prisma.chatChannel.findFirst({
    where: { id: channelId, lodgeId: lodge.id },
  });
  if (!channel) throw new Error("Channel not found");
  if (channel.visibility === "officers" && !canAccessOfficerChat(session.user.role)) {
    throw new Error("Officers channel only");
  }
  await prisma.chatMessage.create({
    data: {
      lodgeId: lodge.id,
      channelId,
      authorId: session.user.email ?? undefined,
      authorLabel:
        session.user.name || session.user.email?.split("@")[0] || "Brother",
      body,
    },
  });
  revalidatePath("/portal/chat");
  revalidatePath(`/portal/chat/${channel.slug}`);
}
