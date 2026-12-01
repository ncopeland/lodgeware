import { existsSync } from "node:fs";
import { prisma } from "@/lib/db";
import { getPublicCopy, lodgeDisplayName } from "@/lib/public-copy";
import { siteBaseUrl } from "@/lib/site-url";
import { getLodge, loadTenantFile } from "@/lib/tenant";
import { decryptMailSecret } from "@/lib/mail-secret";
import {
  emptyStoredMail,
  resolveMailDelivery,
  type OfficerMailbox,
  type ResolvedMail,
  type StoredMail,
} from "@/lib/mail-settings";

const SENDMAIL_PATH = process.env.SENDMAIL_PATH?.trim() || "/usr/sbin/sendmail";

export function storedMailFromRow(row: {
  fromName: string;
  fromAddress: string;
  replyTo: string;
  transport: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassCipher: string;
  contactRoles: string;
  contactExtra: string;
  petitionRoles: string;
  petitionExtra: string;
}): StoredMail {
  const transport = row.transport === "smtp" || row.transport === "sendmail" ? row.transport : "";
  const roles = (raw: string) =>
    raw
      .split(",")
      .map((part) => part.trim())
      .filter((part): part is "secretary" | "wm" => part === "secretary" || part === "wm");
  const extras = (raw: string) =>
    raw
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  return {
    fromName: row.fromName,
    fromAddress: row.fromAddress,
    replyTo: row.replyTo,
    transport,
    smtpHost: row.smtpHost,
    smtpPort: row.smtpPort,
    smtpSecure: row.smtpSecure,
    smtpUser: row.smtpUser,
    smtpPassCipher: row.smtpPassCipher,
    contactRoles: roles(row.contactRoles),
    contactExtra: extras(row.contactExtra),
    petitionRoles: roles(row.petitionRoles),
    petitionExtra: extras(row.petitionExtra),
  };
}

export async function loadResolvedMail(): Promise<ResolvedMail> {
  const tenant = loadTenantFile();
  let siteHost = "localhost";
  try {
    siteHost = new URL(siteBaseUrl()).hostname;
  } catch {
    siteHost = "localhost";
  }
  let stored = emptyStoredMail();
  let officers: OfficerMailbox[] = [];
  let smtpPass = "";
  try {
    const lodge = await getLodge();
    const row = await prisma.mailSettings.findUnique({ where: { lodgeId: lodge.id } });
    if (row) stored = storedMailFromRow(row);
    const seats = await prisma.officerSeat.findMany({
      where: { lodgeId: lodge.id },
      select: { office: true, holderEmail: true },
    });
    officers = seats.map((seat) => ({ office: seat.office, email: seat.holderEmail }));
    if (stored.smtpPassCipher && !process.env.SMTP_HOST?.trim()) {
      smtpPass = decryptMailSecret(stored.smtpPassCipher, process.env.NEXTAUTH_SECRET || "");
    }
  } catch (error) {
    if (stored.smtpPassCipher && !process.env.SMTP_HOST?.trim()) throw error;
  }
  const copy = getPublicCopy(tenant);
  return resolveMailDelivery({
    env: process.env,
    stored,
    siteHost,
    tenantEmail: tenant.contact?.email || "",
    fromNameFallback: copy.contactFromName?.trim() || `${lodgeDisplayName(tenant)} Website`,
    officers,
    sendmailAvailable: existsSync(SENDMAIL_PATH),
    smtpPass,
  });
}
