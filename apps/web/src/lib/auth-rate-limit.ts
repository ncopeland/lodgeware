/**
 * In-memory auth rate limiter (per Node process). Sufficient for a
 * single-host LodgeWare instance. Does not share state across instances,
 * which is intentional — each lodge has its own process.
 */
type Bucket = { times: number[] };

const buckets = new Map<string, Bucket>();

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_PER_IP = 10;
const LOGIN_MAX_PER_EMAIL = 5;
const RESET_WINDOW_MS = 15 * 60 * 1000;
const RESET_MAX_PER_IP = 5;

function take(
  key: string,
  windowMs: number,
  max: number,
): { ok: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  const bucket = buckets.get(key) ?? { times: [] };
  bucket.times = bucket.times.filter((t) => now - t < windowMs);
  if (bucket.times.length >= max) {
    const oldest = bucket.times[0] ?? now;
    buckets.set(key, bucket);
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)),
    };
  }
  bucket.times.push(now);
  buckets.set(key, bucket);
  return { ok: true, remaining: max - bucket.times.length, retryAfterSec: 0 };
}

export function clientIpFrom(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  return "unknown";
}

export function rateLimitLogin(ip: string, email?: string): {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
} {
  const byIp = take(`login:ip:${ip}`, LOGIN_WINDOW_MS, LOGIN_MAX_PER_IP);
  if (!byIp.ok) return byIp;
  if (email) {
    const normalized = email.trim().toLowerCase();
    if (normalized) {
      const byEmail = take(
        `login:email:${normalized}`,
        LOGIN_WINDOW_MS,
        LOGIN_MAX_PER_EMAIL,
      );
      if (!byEmail.ok) return byEmail;
      return {
        ok: true,
        remaining: Math.min(byIp.remaining, byEmail.remaining),
        retryAfterSec: 0,
      };
    }
  }
  return byIp;
}

export function rateLimitPasswordReset(ip: string): {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
} {
  return take(`reset:ip:${ip}`, RESET_WINDOW_MS, RESET_MAX_PER_IP);
}
