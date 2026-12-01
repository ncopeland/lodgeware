"use server";

import { redirect } from "next/navigation";
import { requireOfficer } from "@/lib/officer-auth";
import { canManageSiteSettings } from "@/lib/roles";
import { prisma } from "@/lib/db";
import { getLodge } from "@/lib/tenant";
import { siteBaseUrl } from "@/lib/site-url";
import { encryptMailSecret } from "@/lib/mail-secret";
import { applyMailForm, emptyStoredMail, roleList } from "@/lib/mail-settings";
import { storedMailFromRow } from "@/lib/mail-runtime";
import { sendPlainMail } from "@/lib/mail";

function back(ok: boolean, message: string) {
  const key = ok ? "ok" : "error";
  redirect(`/portal/mail?${key}=${encodeURIComponent(message)}`);
}

async function requireMailOfficer() {
  const ctx = await requireOfficer();
  if (!canManageSiteSettings(ctx.role)) throw new Error("Forbidden");
  return ctx;
}

export async function saveMailSettings(formData: FormData) {
  await requireMailOfficer();
  const lodge = await getLodge();
  const existing = await prisma.mailSettings.findUnique({ where: { lodgeId: lodge.id } });
  const previous = existing ? storedMailFromRow(existing) : emptyStoredMail();
  let siteHost = "localhost";
  try {
    siteHost = new URL(siteBaseUrl()).hostname;
  } catch {
    siteHost = "localhost";
  }
  const transportLocked = Boolean(process.env.SMTP_HOST?.trim() || process.env.MAIL_TRANSPORT?.trim());
  const recipientsLocked = Boolean(process.env.CONTACT_TO?.trim());
  const fromLocked = Boolean(process.env.CONTACT_FROM?.trim());
  const applied = applyMailForm({
    previous,
    env: process.env,
    siteHost,
    appSecret: process.env.NEXTAUTH_SECRET || "",
    encrypt: encryptMailSecret,
    form: {
      fromName: String(formData.get("fromName") || ""),
      fromAddress: fromLocked ? previous.fromAddress : String(formData.get("fromAddress") || ""),
      replyTo: String(formData.get("replyTo") || ""),
      transport: transportLocked ? previous.transport : String(formData.get("transport") || ""),
      smtpHost: transportLocked ? previous.smtpHost : String(formData.get("smtpHost") || ""),
      smtpPort: transportLocked ? String(previous.smtpPort) : String(formData.get("smtpPort") || ""),
      smtpSecure: transportLocked ? previous.smtpSecure : formData.get("smtpSecure") === "on",
      smtpUser: transportLocked ? previous.smtpUser : String(formData.get("smtpUser") || ""),
      smtpPassword: transportLocked ? "" : String(formData.get("smtpPassword") || ""),
      clearSmtpPassword: transportLocked ? false : formData.get("clearSmtpPassword") === "on",
      contactSecretary: recipientsLocked ? previous.contactRoles.includes("secretary") : formData.get("contactSecretary") === "on",
      contactWm: recipientsLocked ? previous.contactRoles.includes("wm") : formData.get("contactWm") === "on",
      contactExtra: recipientsLocked ? previous.contactExtra.join(", ") : String(formData.get("contactExtra") || ""),
      petitionSecretary: recipientsLocked ? previous.petitionRoles.includes("secretary") : formData.get("petitionSecretary") === "on",
      petitionWm: recipientsLocked ? previous.petitionRoles.includes("wm") : formData.get("petitionWm") === "on",
      petitionExtra: recipientsLocked ? previous.petitionExtra.join(", ") : String(formData.get("petitionExtra") || ""),
    },
  });
  if (!applied.ok) back(false, applied.error);
  const stored = applied.ok ? applied.stored : emptyStoredMail();
  const data = {
    fromName: stored.fromName,
    fromAddress: stored.fromAddress,
    replyTo: stored.replyTo,
    transport: stored.transport,
    smtpHost: stored.smtpHost,
    smtpPort: stored.smtpPort,
    smtpSecure: stored.smtpSecure,
    smtpUser: stored.smtpUser,
    smtpPassCipher: stored.smtpPassCipher,
    contactRoles: roleList(stored.contactRoles),
    contactExtra: stored.contactExtra.join(","),
    petitionRoles: roleList(stored.petitionRoles),
    petitionExtra: stored.petitionExtra.join(","),
  };
  await prisma.mailSettings.upsert({
    where: { lodgeId: lodge.id },
    create: { lodgeId: lodge.id, ...data },
    update: data,
  });
  back(true, "Email settings saved.");
}

export async function sendTestMail() {
  const ctx = await requireMailOfficer();
  try {
    await sendPlainMail({
      to: ctx.email,
      subject: "LodgeWare test email",
      text: "This is a test email from the lodge Email settings page. If you can read it, outgoing mail is working.",
    });
  } catch (error) {
    back(false, error instanceof Error ? error.message : "Test email was not sent.");
  }
  back(true, `Test email sent to ${ctx.email}.`);
}
