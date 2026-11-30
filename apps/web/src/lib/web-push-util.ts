export type ParsedSubscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

export type PushPayload = {
  title: string;
  body: string;
  url: string;
};

export type PushSendResult = {
  sent: number;
  gone: number;
  failed: number;
};

export type VapidEnv = {
  WEB_PUSH_VAPID_PUBLIC_KEY?: string;
  WEB_PUSH_VAPID_PRIVATE_KEY?: string;
  WEB_PUSH_VAPID_SUBJECT?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  SITE_URL?: string;
  NEXTAUTH_URL?: string;
  AUTH_URL?: string;
};

export type VapidConfig = {
  publicKey: string;
  privateKey: string;
  subject: string;
};

function isB64Url(s: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(s);
}

/** Validate a browser PushSubscription JSON body. */
export function parseSubscription(input: unknown): ParsedSubscription | null {
  if (!input || typeof input !== "object") return null;
  const o = input as Record<string, unknown>;
  const endpoint = typeof o.endpoint === "string" ? o.endpoint.trim() : "";
  const keys =
    o.keys && typeof o.keys === "object" ? (o.keys as Record<string, unknown>) : {};
  const p256dh =
    typeof keys.p256dh === "string"
      ? keys.p256dh.trim()
      : typeof o.p256dh === "string"
        ? o.p256dh.trim()
        : "";
  const auth =
    typeof keys.auth === "string"
      ? keys.auth.trim()
      : typeof o.auth === "string"
        ? o.auth.trim()
        : "";
  if (!/^https:\/\//i.test(endpoint) || endpoint.length > 2048) return null;
  if (!isB64Url(p256dh) || !isB64Url(auth)) return null;
  if (p256dh.length < 20 || p256dh.length > 200) return null;
  if (auth.length < 8 || auth.length > 200) return null;
  return { endpoint, p256dh, auth };
}

/** Redact endpoints, keys, and long tokens so push errors can be logged. */
export function safePushError(err: unknown): string {
  const msg = err instanceof Error ? err.message : "push failed";
  return msg
    .replace(/https?:\/\/\S+/gi, "[redacted]")
    .replace(/web-push|vapid|p256dh|private[_-]?key|authorization\s*:\s*\S+/gi, "[redacted]")
    .replace(/[A-Za-z0-9_-]{40,}/g, "[redacted]")
    .slice(0, 180);
}

function firstNonEmpty(...values: Array<string | undefined>): string {
  for (const value of values) {
    const trimmed = (value || "").trim();
    if (trimmed) return trimmed;
  }
  return "";
}

function originOf(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * VAPID subject from an explicit mailto: or http(s) URL, otherwise the
 * configured site origin. There is no built-in subject.
 */
export function resolveVapidSubject(env: VapidEnv): string | null {
  const explicit = firstNonEmpty(env.WEB_PUSH_VAPID_SUBJECT, env.VAPID_SUBJECT);
  if (explicit.startsWith("mailto:") && explicit.length > "mailto:".length) {
    return explicit;
  }
  if (explicit.startsWith("https://") || explicit.startsWith("http://")) {
    return originOf(explicit);
  }
  const site = firstNonEmpty(env.SITE_URL, env.NEXTAUTH_URL, env.AUTH_URL);
  if (site.startsWith("https://") || site.startsWith("http://")) {
    return originOf(site);
  }
  return null;
}

export function readVapidConfig(env: VapidEnv): VapidConfig | null {
  const publicKey = firstNonEmpty(env.WEB_PUSH_VAPID_PUBLIC_KEY, env.VAPID_PUBLIC_KEY);
  const privateKey = firstNonEmpty(env.WEB_PUSH_VAPID_PRIVATE_KEY, env.VAPID_PRIVATE_KEY);
  const subject = resolveVapidSubject(env);
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

export function pushModuleEnabled(opts: { file?: boolean; column?: boolean | null }): boolean {
  return opts.file === true || opts.column === true;
}

export type PushAuthDecision =
  | { ok: true }
  | { ok: false; status: 401 | 404 | 503; error: string };

/** Subscribe, unsubscribe, and self-test all require a signed-in active member. */
export function pushSubscribeDecision(input: {
  hasSession: boolean;
  moduleOn: boolean;
  configured: boolean;
  userActive: boolean;
}): PushAuthDecision {
  if (!input.hasSession) return { ok: false, status: 401, error: "Unauthorized" };
  if (!input.moduleOn) return { ok: false, status: 404, error: "Not found" };
  if (!input.configured) return { ok: false, status: 503, error: "Push is not configured" };
  if (!input.userActive) return { ok: false, status: 401, error: "Unauthorized" };
  return { ok: true };
}

/** Self-test queries only the calling member. A missing user id is refused. */
export function selfTestSubscriptionWhere(lodgeId: string, userId: string) {
  const id = userId.trim();
  if (!id) throw new Error("self-test requires the calling user");
  return { lodgeId, userId: id, user: { active: true as const } };
}

/** Opted-in active members of this lodge. Not the public site. */
export function memberFanoutWhere(lodgeId: string) {
  return { lodgeId, user: { active: true as const } };
}

export function pushStatusOutcome(statusCode: number): "sent" | "gone" | "failed" {
  if (statusCode === 404 || statusCode === 410) return "gone";
  if (statusCode >= 200 && statusCode < 300) return "sent";
  return "failed";
}

export async function settlePushResult(
  outcome: "sent" | "gone" | "failed",
  remove: () => Promise<void>,
): Promise<"sent" | "gone" | "failed"> {
  if (outcome === "gone") await remove();
  return outcome;
}

export function reminderSchedulerMode(raw: string | undefined): "inline" | "external" | "off" {
  const mode = (raw || "inline").trim().toLowerCase();
  if (mode === "off" || mode === "external") return mode;
  return "inline";
}

/** Lead time before startsAt. Default 24 hours. Clamped to 1–168 hours. */
export function reminderLeadMs(raw: string | undefined): number {
  const n = Number((raw || "").trim());
  if (!Number.isFinite(n) || n < 1 || n > 168) return 24 * 60 * 60 * 1000;
  return Math.round(n * 60 * 60 * 1000);
}
