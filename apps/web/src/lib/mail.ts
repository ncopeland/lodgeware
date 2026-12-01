import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { loadTenantFile } from "@/lib/tenant";
import { siteBaseUrl } from "@/lib/site-url";
import { getPublicCopy, lodgeDisplayName } from "@/lib/public-copy";
import type { ContactAttachment } from "@/lib/contact-attachments";
import { sendSmtp } from "@/lib/smtp";
import { mailKillReason, type ResolvedMail } from "@/lib/mail-settings";
import { loadResolvedMail } from "@/lib/mail-runtime";

export function contactDeliveryAddress(): string {
  const configured =
    process.env.CONTACT_TO?.trim() || loadTenantFile().contact.email?.trim();
  if (!configured) {
    throw new Error(
      "No contact delivery address configured (set CONTACT_TO or tenant.contact.email).",
    );
  }
  return configured;
}

export function contactFromAddress(): string {
  const explicit = process.env.CONTACT_FROM?.trim();
  if (explicit) return explicit;
  try {
    const host = new URL(siteBaseUrl()).hostname;
    if (host && host !== "127.0.0.1" && host !== "localhost") {
      return `noreply@${host}`;
    }
  } catch {
    /* fall through */
  }
  return "noreply@localhost";
}

export type MailTransport = "smtp" | "sendmail" | "none";

const SENDMAIL_PATH = process.env.SENDMAIL_PATH?.trim() || "/usr/sbin/sendmail";

export function mailUnconfiguredMessage(): string {
  return (
    "Outbound email is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS " +
    "in the instance .env (your own mail account), or install a local sendmail-compatible program. " +
    "LodgeWare does not provide a shared mail hub. See docs/self-hosting.md."
  );
}

export function mailTransport(): MailTransport {
  const forced = (process.env.MAIL_TRANSPORT?.trim() || "").toLowerCase();
  if (forced === "none") return "none";
  if (forced === "smtp") return process.env.SMTP_HOST?.trim() ? "smtp" : "none";
  if (forced === "sendmail") return existsSync(SENDMAIL_PATH) ? "sendmail" : "none";
  if (process.env.SMTP_HOST?.trim()) return "smtp";
  if (existsSync(SENDMAIL_PATH)) return "sendmail";
  return "none";
}

export function mailConfigured(): boolean {
  if (mailKillReason(process.env)) return false;
  return mailTransport() !== "none";
}

async function officerMailPlan(): Promise<ResolvedMail | null> {
  if (mailKillReason(process.env)) return null;
  try {
    return await loadResolvedMail();
  } catch {
    return null;
  }
}

export const VISITOR_MAIL_UNAVAILABLE =
  "This lodge has not finished setting up outgoing email. Please try another contact method, or try again later.";

function encodeSubject(s: string): string {
  return `=?UTF-8?B?${Buffer.from(s).toString("base64")}?=`;
}

export async function sendContactMail(opts: {
  name: string;
  email: string;
  phone?: string;
  message: string;
  ip?: string;
  ua?: string;
  attachments?: ContactAttachment[];
}): Promise<void> {
  const plan = await officerMailPlan();
  const to = plan?.contactTo.join(", ") || contactDeliveryAddress();
  const from = plan?.fromAddress || contactFromAddress();
  const copy = getPublicCopy();
  const subject = `${copy.contactSubjectPrefix ?? lodgeDisplayName() + ' contact'}: ${opts.name.slice(0, 60)}`;
  const textBody = [
    `Name: ${opts.name}`,
    `Email: ${opts.email}`,
    opts.phone ? `Phone (visitor-provided): ${opts.phone}` : "Phone: (none)",
    opts.attachments?.length
      ? `Attachments: ${opts.attachments.map((a) => a.filename).join(", ")}`
      : "Attachments: (none)",
    "",
    opts.message,
    "",
    "---",
    `IP: ${opts.ip ?? ""}`,
    `UA: ${opts.ua ?? ""}`,
  ].join("\n");

  const safeName = opts.name.replace(/[\r\n"]/g, "");
  const attachments = opts.attachments ?? [];
  const boundary = `lw_${randomBytes(12).toString("hex")}`;

  const headers = [
    `From: ${(plan?.fromName || getPublicCopy().contactFromName || lodgeDisplayName() + " Website").replace(/[\r\n"]/g, "")} <${from}>`,
    `To: <${to}>`,
    `Reply-To: ${safeName} <${opts.email}>`,
    `Subject: ${encodeSubject(subject.replace(/[\r\n]/g, ""))}`,
    "MIME-Version: 1.0",
  ];

  let payload: Buffer;
  if (!attachments.length) {
    headers.push("Content-Type: text/plain; charset=UTF-8");
    headers.push("Content-Transfer-Encoding: 8bit");
    payload = Buffer.from(
      headers.join("\r\n") +
        "\r\n\r\n" +
        textBody.replace(/\n\./g, "\n..").replace(/\n/g, "\r\n"),
      "utf8"
    );
  } else {
    headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
    const parts: Buffer[] = [];
    parts.push(
      Buffer.from(
        `--${boundary}\r\n` +
          `Content-Type: text/plain; charset=UTF-8\r\n` +
          `Content-Transfer-Encoding: 8bit\r\n\r\n` +
          textBody.replace(/\n/g, "\r\n") +
          `\r\n`,
        "utf8"
      )
    );
    for (const a of attachments) {
      const b64 = a.data.toString("base64").replace(/(.{76})/g, "$1\r\n");
      parts.push(
        Buffer.from(
          `--${boundary}\r\n` +
            `Content-Type: ${a.contentType}; name="${a.filename}"\r\n` +
            `Content-Transfer-Encoding: base64\r\n` +
            `Content-Disposition: attachment; filename="${a.filename}"\r\n\r\n`,
          "utf8"
        )
      );
      parts.push(Buffer.from(b64 + "\r\n", "utf8"));
    }
    parts.push(Buffer.from(`--${boundary}--\r\n`, "utf8"));
    payload = Buffer.concat([
      Buffer.from(headers.join("\r\n") + "\r\n\r\n", "utf8"),
      ...parts,
    ]);
  }

  await deliverMail(payload, from, [to]);
}

async function deliverMail(
  payload: Buffer,
  envelopeFrom: string,
  envelopeTo: string[],
): Promise<void> {
  const kill = mailKillReason(process.env);
  if (kill === "host") throw new Error("Outbound email is turned off by the host.");
  if (kill === "demo") throw new Error("Demo mode does not send email.");
  const plan = await officerMailPlan();
  if (plan?.transport === "smtp" && plan.smtpHost) {
    await sendSmtp({
      envelopeFrom,
      envelopeTo,
      payload,
      settings: {
        host: plan.smtpHost,
        port: plan.smtpPort,
        secure: plan.smtpSecure,
        user: plan.smtpUser,
        pass: plan.smtpPass,
      },
    });
    return;
  }
  const transport = plan?.transport ?? mailTransport();
  if (transport === "smtp") {
    await sendSmtp({ envelopeFrom, envelopeTo, payload });
    return;
  }
  if (transport === "sendmail") {
    await sendmailRaw(payload, envelopeFrom);
    return;
  }
  throw new Error(mailUnconfiguredMessage());
}

async function sendmailRaw(
  payload: Buffer,
  envelopeFrom?: string,
): Promise<void> {
  const from = (envelopeFrom || contactFromAddress()).replace(/[\r\n<>]/g, "");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(SENDMAIL_PATH, ["-t", "-i", "-f", from], {
      stdio: ["pipe", "ignore", "pipe"],
    });
    let err = "";
    child.stderr.on("data", (d) => {
      err += String(d);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(err || `sendmail exit ${code}`));
    });
    child.stdin.write(payload);
    child.stdin.end();
  });
}

export async function sendPlainMail(opts: {
  to: string;
  subject: string;
  text: string;
  fromName?: string;
}): Promise<void> {
  const plan = await officerMailPlan();
  const from = plan?.fromAddress || contactFromAddress();
  const fromName = (opts.fromName || plan?.fromName || "LodgeWare").replace(/[\r\n"]/g, "");
  const headers = [
    `From: ${fromName} <${from}>`,
    `To: <${opts.to}>`,
    `Subject: ${encodeSubject(opts.subject.replace(/[\r\n]/g, ""))}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
  ];
  const payload = Buffer.from(
    headers.join("\r\n") +
      "\r\n\r\n" +
      opts.text.replace(/\n\./g, "\n..").replace(/\n/g, "\r\n"),
    "utf8",
  );
  await deliverMail(payload, from, [opts.to]);
}

export async function sendPasswordResetMail(opts: {
  to: string;
  lodgeName: string;
  lodgeNumber: string;
  resetUrl: string;
}): Promise<void> {
  const subject = `LodgeWare password reset — ${opts.lodgeName} No. ${opts.lodgeNumber}`;
  const text = [
    `An officer in your lodge has requested you click the link to reset your LodgeWare Password for ${opts.lodgeName} #${opts.lodgeNumber} and login to your account.`,
    "",
    opts.resetUrl,
    "",
    "This link expires in 72 hours. If you did not expect this email, you can ignore it.",
    "",
    "— LodgeWare",
  ].join("\n");
  await sendPlainMail({
    to: opts.to,
    subject,
    text,
    fromName: "LodgeWare",
  });
}

/** Membership petition from the public /join online form. */
export async function sendPetitionMail(opts: {
  name: string;
  email?: string;
  phone?: string;
  body: string;
  subjectLodge?: string;
  ip?: string;
  ua?: string;
}): Promise<void> {
  const plan = await officerMailPlan();
  const to = plan?.petitionTo.join(", ") || contactDeliveryAddress();
  const from = plan?.fromAddress || contactFromAddress();
  const lodgeBit = opts.subjectLodge || "Lodge";
  const subject = `${lodgeBit} petition: ${opts.name.slice(0, 60)}`;
  const textBody = [
    opts.body,
    "",
    "---",
    `IP: ${opts.ip ?? ""}`,
    `UA: ${opts.ua ?? ""}`,
  ].join("\n");
  const safeName = opts.name.replace(/[\r\n"]/g, "");
  const safeEmail = (opts.email ?? "").replace(/[\r\n<>]/g, "").trim();
  const headers = [
    `From: ${(plan?.fromName || getPublicCopy().contactFromName || lodgeDisplayName() + " Website").replace(/[\r\n"]/g, "")} <${from}>`,
    `To: <${to}>`,
    ...(safeEmail ? [`Reply-To: ${safeName} <${safeEmail}>`] : []),
    `Subject: ${encodeSubject(subject.replace(/[\r\n]/g, ""))}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
  ];
  const payload = Buffer.from(
    headers.join("\r\n") +
      "\r\n\r\n" +
      textBody.replace(/\n\./g, "\n..").replace(/\n/g, "\r\n"),
    "utf8"
  );
  await deliverMail(payload, from, [to]);
}
