/**
 * Fixed-window in-memory rate limiter. Per server instance only: good enough
 * to blunt accidental loops and casual abuse; swap for Upstash/Redis when
 * running many instances (see docs/PLAN.md, Phase 8).
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(key: string, limit: number, windowMs = 60_000) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    if (buckets.size > 10_000) for (const [k, v] of buckets) if (v.resetAt < now) buckets.delete(k);
    return { ok: true, remaining: limit - 1 };
  }
  b.count += 1;
  return { ok: b.count <= limit, remaining: Math.max(0, limit - b.count) };
}

/** Whether `key` has used up `limit` in its current window, without counting this call. */
export function limitReached(key: string, limit: number) {
  const b = buckets.get(key);
  return Boolean(b && b.resetAt >= Date.now() && b.count >= limit);
}
