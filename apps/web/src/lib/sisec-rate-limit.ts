/** Per-process rate limit: N requests / window per officer in a lodge. */
type Bucket = { times: number[] };

const buckets = new Map<string, Bucket>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX = 20;

export function rateLimitSisec(lodgeId: string, userId: string): {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
} {
  const key = `${lodgeId}:${userId}`;
  const now = Date.now();
  const bucket = buckets.get(key) ?? { times: [] };
  bucket.times = bucket.times.filter((t) => now - t < WINDOW_MS);
  if (bucket.times.length >= MAX) {
    const oldest = bucket.times[0] ?? now;
    buckets.set(key, bucket);
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000)),
    };
  }
  bucket.times.push(now);
  buckets.set(key, bucket);
  return { ok: true, remaining: MAX - bucket.times.length, retryAfterSec: 0 };
}
