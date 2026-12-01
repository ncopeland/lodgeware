/**
 * Officer email settings. Pure: env locks win, and a blank SMTP password
 * does not reveal or replace the saved ciphertext.
 */
function demoMailDisabled(env: MailEnv): boolean {
  const on = (value: string | undefined) => ["1", "true", "yes", "on"].includes((value ?? "").trim().toLowerCase());
  return on(env.DEMO_AUTO_LOGIN) || on(env.DEMO_MODE);
}

export type MailRole = "secretary" | "wm";
export type MailKind = "contact" | "petition" | "reset";
export type MailTransportChoice = "" | "sendmail" | "smtp";

export type StoredMail = {
  fromName: string;
  fromAddress: string;
  replyTo: string;
  transport: MailTransportChoice;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassCipher: string;
  contactRoles: MailRole[];
  contactExtra: string[];
  petitionRoles: MailRole[];
  petitionExtra: string[];
};

export type OfficerMailbox = { office: string; email: string | null | undefined };

export type MailEnv = Record<string, string | undefined>;

export type ResolvedMail = {
  killed: false | "demo" | "host";
  fromName: string;
  fromAddress: string;
  fromLocked: boolean;
  replyTo: string;
  contactTo: string[];
  petitionTo: string[];
  recipientsLocked: boolean;
  transport: "smtp" | "sendmail" | "none";
  transportLocked: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  /** Present only for a send. Never return this to the browser. */
  smtpPass: string;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES: MailRole[] = ["secretary", "wm"];

export function emptyStoredMail(): StoredMail {
  return {
    fromName: "",
    fromAddress: "",
    replyTo: "",
    transport: "",
    smtpHost: "",
    smtpPort: 587,
    smtpSecure: false,
    smtpUser: "",
    smtpPassCipher: "",
    contactRoles: [],
    contactExtra: [],
    petitionRoles: [],
    petitionExtra: [],
  };
}

function flag(value: string | undefined): boolean {
  const v = (value ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

function cleanLine(value: string, max = 200): string {
  return value.replace(/[\r\n\0]/g, "").trim().slice(0, max);
}

export function parseEmail(raw: string): string | null {
  const value = cleanLine(raw, 200).toLowerCase();
  if (!value || !EMAIL.test(value) || value.includes(">") || value.includes("<")) return null;
  return value;
}

export function parseAddressList(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const email = parseEmail(part);
    if (email && !out.includes(email)) out.push(email);
  }
  return out.slice(0, 10);
}

export function parseRoleList(raw: string): MailRole[] {
  const out: MailRole[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const value = part.trim().toLowerCase();
    const role: MailRole | null = value === "secretary" || value === "s" ? "secretary" : value === "wm" ? "wm" : null;
    if (role && !out.includes(role)) out.push(role);
  }
  return out;
}

export function roleList(roles: readonly MailRole[]): string {
  return ROLES.filter((role) => roles.includes(role)).join(",");
}

/** Host kill switch. Demo mode stays off unless the host sets MAIL_ENABLED=1. MAIL_DISABLED always wins. */
export function mailKillReason(env: MailEnv): null | "demo" | "host" {
  if (flag(env.MAIL_DISABLED)) return "host";
  if (demoMailDisabled(env) && !flag(env.MAIL_ENABLED)) return "demo";
  return null;
}

export function allowedFromDomains(env: MailEnv, siteHost: string): string[] {
  const listed = (env.MAIL_ALLOWED_FROM_DOMAINS ?? "")
    .split(/[,\s]+/)
    .map((part) => part.trim().toLowerCase().replace(/^@/, "").replace(/\.$/, ""))
    .filter(Boolean);
  if (listed.length) return [...new Set(listed)];
  const host = siteHost.trim().toLowerCase().replace(/^www\./, "");
  if (!host || host === "localhost" || host === "127.0.0.1" || host === "::1") return ["localhost"];
  return [host];
}

export function defaultFromAddress(siteHost: string, env: MailEnv = {}): string {
  return `noreply@${allowedFromDomains(env, siteHost)[0] || "localhost"}`;
}

export function fromAddressError(address: string, domains: readonly string[]): string | null {
  if (!address) return null;
  const email = parseEmail(address);
  if (!email) return "Sender address must be an email address.";
  const domain = email.split("@")[1] || "";
  if (!domains.includes(domain)) {
    return `Sender address must use ${domains.join(" or ")}.`;
  }
  return null;
}

export function officerEmail(officers: readonly OfficerMailbox[], role: MailRole): string | null {
  const wanted = role === "wm" ? ["wm"] : ["s", "secretary", "sec"];
  for (const seat of officers) {
    const office = seat.office.trim().toLowerCase();
    if (!wanted.includes(office)) continue;
    const email = parseEmail(seat.email || "");
    if (email) return email;
  }
  return null;
}

export type MailFormInput = {
  fromName?: string;
  fromAddress?: string;
  replyTo?: string;
  transport?: string;
  smtpHost?: string;
  smtpPort?: string;
  smtpSecure?: boolean;
  smtpUser?: string;
  smtpPassword?: string;
  clearSmtpPassword?: boolean;
  contactSecretary?: boolean;
  contactWm?: boolean;
  contactExtra?: string;
  petitionSecretary?: boolean;
  petitionWm?: boolean;
  petitionExtra?: string;
};

export function applyMailForm(opts: {
  previous: StoredMail;
  form: MailFormInput;
  env: MailEnv;
  siteHost: string;
  appSecret: string;
  encrypt: (plain: string, secret: string) => string;
}): { ok: true; stored: StoredMail } | { ok: false; error: string } {
  const domains = allowedFromDomains(opts.env, opts.siteHost);
  const fromAddress = cleanLine(opts.form.fromAddress || "", 200);
  const fromError = fromAddressError(fromAddress, domains);
  if (fromError) return { ok: false, error: fromError };
  const replyRaw = cleanLine(opts.form.replyTo || "", 200);
  const replyTo = replyRaw ? parseEmail(replyRaw) : "";
  if (replyRaw && !replyTo) return { ok: false, error: "Reply-To must be an email address." };
  const transportRaw = (opts.form.transport || "").trim().toLowerCase();
  const transport: MailTransportChoice =
    transportRaw === "smtp" || transportRaw === "sendmail" ? transportRaw : "";
  const port = Number((opts.form.smtpPort || "").trim() || "587");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: "SMTP port must be between 1 and 65535." };
  }
  const contactExtra = parseAddressList(opts.form.contactExtra || "");
  const petitionExtra = parseAddressList(opts.form.petitionExtra || "");
  if ((opts.form.contactExtra || "").trim() && contactExtra.length === 0) {
    return { ok: false, error: "Contact addresses must be email addresses." };
  }
  if ((opts.form.petitionExtra || "").trim() && petitionExtra.length === 0) {
    return { ok: false, error: "Petition addresses must be email addresses." };
  }
  let smtpPassCipher = opts.previous.smtpPassCipher;
  if (opts.form.clearSmtpPassword) smtpPassCipher = "";
  const nextPassword = opts.form.smtpPassword || "";
  if (nextPassword) {
    try {
      smtpPassCipher = opts.encrypt(nextPassword, opts.appSecret);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Password was not saved." };
    }
    if (smtpPassCipher.includes(nextPassword)) {
      return { ok: false, error: "Password was not saved." };
    }
  }
  const roles = (secretary?: boolean, wm?: boolean): MailRole[] => {
    const list: MailRole[] = [];
    if (secretary) list.push("secretary");
    if (wm) list.push("wm");
    return list;
  };
  return {
    ok: true,
    stored: {
      fromName: cleanLine(opts.form.fromName || "", 120),
      fromAddress: fromAddress ? parseEmail(fromAddress) || "" : "",
      replyTo: replyTo || "",
      transport,
      smtpHost: cleanLine(opts.form.smtpHost || "", 200),
      smtpPort: port,
      smtpSecure: Boolean(opts.form.smtpSecure) || port === 465,
      smtpUser: cleanLine(opts.form.smtpUser || "", 200),
      smtpPassCipher,
      contactRoles: roles(opts.form.contactSecretary, opts.form.contactWm),
      contactExtra,
      petitionRoles: roles(opts.form.petitionSecretary, opts.form.petitionWm),
      petitionExtra,
    },
  };
}

/** What the settings page may render. The password ciphertext is not included. */
export function mailSettingsView(stored: StoredMail, env: MailEnv, siteHost: string) {
  return {
    fromName: stored.fromName,
    fromAddress: stored.fromAddress,
    replyTo: stored.replyTo,
    transport: stored.transport,
    smtpHost: stored.smtpHost,
    smtpPort: stored.smtpPort,
    smtpSecure: stored.smtpSecure,
    smtpUser: stored.smtpUser,
    smtpPasswordSet: Boolean(stored.smtpPassCipher),
    contactRoles: stored.contactRoles,
    contactExtra: stored.contactExtra.join(", "),
    petitionRoles: stored.petitionRoles,
    petitionExtra: stored.petitionExtra.join(", "),
    allowedDomains: allowedFromDomains(env, siteHost),
    defaultFrom: env.CONTACT_FROM?.trim() || defaultFromAddress(siteHost, env),
    fromLocked: Boolean(env.CONTACT_FROM?.trim()),
    hostFrom: env.CONTACT_FROM?.trim() || "",
    recipientsLocked: Boolean(env.CONTACT_TO?.trim()),
    hostTo: env.CONTACT_TO?.trim() || "",
    transportLocked: Boolean(env.SMTP_HOST?.trim() || env.MAIL_TRANSPORT?.trim()),
    hostTransport: (env.MAIL_TRANSPORT?.trim() || (env.SMTP_HOST?.trim() ? "smtp" : "")).toLowerCase(),
    killed: mailKillReason(env),
  };
}

function roleAddresses(officers: readonly OfficerMailbox[], roles: readonly MailRole[]): string[] {
  const out: string[] = [];
  for (const role of roles) {
    const email = officerEmail(officers, role);
    if (email && !out.includes(email)) out.push(email);
  }
  return out;
}

function kindRecipients(
  locked: string,
  roles: readonly MailRole[],
  extra: readonly string[],
  officers: readonly OfficerMailbox[],
  tenantEmail: string,
): string[] {
  if (locked) return [locked];
  const chosen = [...roleAddresses(officers, roles), ...extra.map((item) => parseEmail(item)).filter((item): item is string => Boolean(item))];
  const unique = [...new Set(chosen)];
  if (unique.length) return unique;
  const fallback = parseEmail(tenantEmail);
  return fallback ? [fallback] : [];
}

export function resolveMailDelivery(opts: {
  env: MailEnv;
  stored: StoredMail;
  siteHost: string;
  tenantEmail?: string;
  fromNameFallback: string;
  officers?: readonly OfficerMailbox[];
  sendmailAvailable: boolean;
  smtpPass?: string;
}): ResolvedMail {
  const killed = mailKillReason(opts.env);
  const hostFrom = opts.env.CONTACT_FROM?.trim() || "";
  const hostTo = parseEmail(opts.env.CONTACT_TO || "") || "";
  const fromAddress = hostFrom || opts.stored.fromAddress || defaultFromAddress(opts.siteHost, opts.env);
  const fromName = opts.stored.fromName || opts.fromNameFallback;
  const officers = opts.officers ?? [];
  const tenantEmail = opts.tenantEmail || "";
  const recipientsLocked = Boolean(hostTo);
  const contactTo = kindRecipients(hostTo, opts.stored.contactRoles, opts.stored.contactExtra, officers, tenantEmail);
  const petitionTo = kindRecipients(hostTo, opts.stored.petitionRoles, opts.stored.petitionExtra, officers, tenantEmail);

  let transport: ResolvedMail["transport"] = "none";
  let transportLocked = false;
  let smtpHost = "";
  let smtpPort = 587;
  let smtpSecure = false;
  let smtpUser = "";
  let smtpPass = "";
  const forced = (opts.env.MAIL_TRANSPORT || "").trim().toLowerCase();
  if (killed || forced === "none") {
    transport = "none";
    transportLocked = Boolean(killed || forced === "none");
  } else if (opts.env.SMTP_HOST?.trim() || forced === "smtp") {
    transportLocked = true;
    smtpHost = opts.env.SMTP_HOST?.trim() || "";
    const port = Number(opts.env.SMTP_PORT?.trim() || (flag(opts.env.SMTP_SECURE) ? 465 : 587));
    smtpPort = Number.isInteger(port) && port > 0 ? port : 587;
    smtpSecure = flag(opts.env.SMTP_SECURE) || smtpPort === 465;
    smtpUser = opts.env.SMTP_USER?.trim() || "";
    smtpPass = opts.env.SMTP_PASS ?? opts.env.SMTP_PASSWORD ?? "";
    transport = smtpHost ? "smtp" : "none";
  } else if (opts.stored.transport === "smtp" && opts.stored.smtpHost) {
    transport = "smtp";
    smtpHost = opts.stored.smtpHost;
    smtpPort = opts.stored.smtpPort;
    smtpSecure = opts.stored.smtpSecure || opts.stored.smtpPort === 465;
    smtpUser = opts.stored.smtpUser;
    smtpPass = opts.smtpPass || "";
  } else if (opts.stored.transport === "sendmail") {
    transport = opts.sendmailAvailable ? "sendmail" : "none";
  } else if (forced === "sendmail") {
    transportLocked = true;
    transport = opts.sendmailAvailable ? "sendmail" : "none";
  } else if (opts.sendmailAvailable) {
    transport = "sendmail";
  }

  return {
    killed: killed ?? false,
    fromName,
    fromAddress,
    fromLocked: Boolean(hostFrom),
    replyTo: opts.stored.replyTo,
    contactTo,
    petitionTo,
    recipientsLocked,
    transport,
    transportLocked,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
  };
}
