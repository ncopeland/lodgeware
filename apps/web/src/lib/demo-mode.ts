/**
 * Demo Secretary limits for one lodge.
 * DEMO_AUTO_LOGIN and DEMO_MODE are the same switch. A real lodge leaves both unset.
 * This module does not check a gate password and does not set a gate cookie.
 * The lodge's own gate calls signInDemoSecretary after its password check.
 *
 * While that account is signed in it cannot open roster, dues, minutes,
 * pipeline, chat, officers, export, ledger, correspondence, email settings,
 * or past-masters pages and APIs. Public website editing stays available.
 * SISec tools whose names mention ledger import, helpdesk, Zammad, mail, or
 * member records are refused for that account.
 */

import { DEMO_SECRETARY_EMAIL, isDemoSecretaryEmail } from "@/lib/demo-access";

export { DEMO_SECRETARY_EMAIL, demoHidesPath, demoSessionMayOpen, isDemoSecretaryEmail } from "@/lib/demo-access";

export const DEMO_SECRETARY_NAME = "Demo Secretary";
export const DEMO_SECRETARY_ROLE = "secretary" as const;
export const DEMO_BANNER_TEXT = "Demo mode, signed in as Demo Secretary";

export const DEMO_SISEC_SESSION_MESSAGE =
  "This demo session has reached its SISec limit. Start a new demo visit later.";
export const DEMO_SISEC_DAILY_MESSAGE =
  "This demo has reached its daily SISec limit. It resets tomorrow.";

/** Public website tables a demo reset may replace. Member records are not in this list. */
export const DEMO_RESET_MODELS = [
  "contentPage",
  "galleryItem",
  "event",
  "siteRegionDraft",
  "siteRegionRevision",
] as const;

export const DEMO_RESET_EXCLUDED = [
  "user",
  "rosterMember",
  "minutesDoc",
  "duesCharge",
  "duesPayment",
  "glRemittance",
  "chatMessage",
  "chatChannel",
  "petitionSubmission",
  "pipelinePerson",
] as const;

/** Name fragments of SISec tools the Demo Secretary must not run. */
const BLOCKED_SISEC_TOOL_MARKERS = [
  "ledger",
  "zammad",
  "helpdesk",
  "mail",
  "email",
  "roster",
  "dues",
  "minute",
  "pipeline",
  "member",
  "pii",
  "correspondence",
  "export",
  "past-master",
  "past_master",
];

export type DemoEnv = Record<string, string | undefined>;
export type OutboundKind = "email" | "push" | "stripe" | "zammad";

function flag(value: string | undefined): boolean {
  const v = (value ?? "").trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes" || v === "on";
}

/** Demo auto sign-in. DEMO_MODE and DEMO_AUTO_LOGIN are the same switch. */
export function demoAutoLoginEnabled(env: DemoEnv): boolean {
  return flag(env.DEMO_AUTO_LOGIN) || flag(env.DEMO_MODE);
}

/** Outbound mail, push, card charges, and support tickets stay off in demo mode. */
export function demoOutboundDisabled(env: DemoEnv): boolean {
  return demoAutoLoginEnabled(env);
}

export function outboundAllowed(kind: OutboundKind, env: DemoEnv): boolean {
  void kind;
  return !demoOutboundDisabled(env);
}

/** The shared demo account has no password and cannot use the password form. */
export function demoAccountPasswordLoginAllowed(email: string | null | undefined): boolean {
  return !isDemoSecretaryEmail(email);
}

export function demoSecretaryRecord(lodgeId: string) {
  return {
    lodgeId,
    email: DEMO_SECRETARY_EMAIL,
    name: DEMO_SECRETARY_NAME,
    role: DEMO_SECRETARY_ROLE,
    passwordHash: null as null,
    active: true,
  };
}

/** False for Demo Secretary tools that read member records, import a ledger, or send mail or tickets. */
export function demoSisecToolAllowed(email: string | null | undefined, name: string): boolean {
  if (!isDemoSecretaryEmail(email)) return true;
  const tool = name.trim().toLowerCase();
  return !BLOCKED_SISEC_TOOL_MARKERS.some((marker) => tool.includes(marker));
}

export function redactSecrets(message: string, env: DemoEnv): string {
  let out = message;
  for (const secret of [env.AI_API_KEY, env.XAI_API_KEY, env.NEXTAUTH_SECRET]) {
    const value = (secret ?? "").trim();
    if (value.length >= 4) out = out.split(value).join("[redacted]");
  }
  return out;
}

export function zammadTicketResult(env: DemoEnv): { ok: false; reason: "demo" | "unconfigured" } {
  if (!outboundAllowed("zammad", env)) return { ok: false, reason: "demo" };
  if (!(env.ZAMMAD_URL ?? "").trim()) return { ok: false, reason: "unconfigured" };
  return { ok: false, reason: "unconfigured" };
}

export function webPushResult(env: DemoEnv): { ok: false; reason: "demo" | "unconfigured" } {
  if (!outboundAllowed("push", env)) return { ok: false, reason: "demo" };
  return { ok: false, reason: "unconfigured" };
}

export function demoContentResetAllowed(env: DemoEnv): boolean {
  return demoAutoLoginEnabled(env);
}

export function nightlyResetShouldRun(env: DemoEnv): boolean {
  return demoContentResetAllowed(env) && flag(env.DEMO_NIGHTLY_RESET);
}

/**
 * After the lodge's own gate accepts its password, call this.
 * When demo auto-login is off, it does nothing. It never checks the password itself.
 */
export async function signInDemoSecretary(request: Request): Promise<{ headers: Headers } | null> {
  if (!demoAutoLoginEnabled(process.env)) return null;
  const { ensureDemoSecretary } = await import("@/lib/demo-user");
  const { encodeDemoSession, demoSessionCookieName, demoSessionCookieSecure } = await import("@/lib/demo-session");
  const { getLodge } = await import("@/lib/tenant");
  const lodge = await getLodge();
  const user = await ensureDemoSecretary(lodge.id);
  const session = await encodeDemoSession(
    { id: user.id, email: user.email, name: user.name },
    lodge.id,
  );
  const secure = demoSessionCookieSecure(process.env.NEXTAUTH_URL) || new URL(request.url).protocol === "https:";
  const headers = new Headers();
  headers.append(
    "Set-Cookie",
    [
      `${demoSessionCookieName(process.env.NEXTAUTH_URL)}=${session.token}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      `Max-Age=${session.maxAge}`,
      secure ? "Secure" : "",
    ]
      .filter(Boolean)
      .join("; "),
  );
  return { headers };
}
