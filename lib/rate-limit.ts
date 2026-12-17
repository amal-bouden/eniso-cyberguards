type RateLimitRecord = {
  timestamps: number[];
};

const store = new Map<string, RateLimitRecord>();

// Clean up expired entries every 5 minutes
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of store.entries()) {
    record.timestamps = record.timestamps.filter((ts) => now - ts < 60000);
    if (record.timestamps.length === 0) {
      store.delete(key);
    }
  }
}, 300000);

/**
 * Check if an key exceeds maxAttempts in a given time window (in ms).
 */
export function checkRateLimit(
  key: string,
  maxAttempts = 12,
  windowMs = 60000
): { allowed: boolean; remaining: number; resetMs: number } {
  const now = Date.now();
  let record = store.get(key);

  if (!record) {
    record = { timestamps: [] };
    store.set(key, record);
  }

  // Filter out timestamps outside window
  record.timestamps = record.timestamps.filter((ts) => now - ts < windowMs);

  if (record.timestamps.length >= maxAttempts) {
    const oldest = record.timestamps[0];
    const resetMs = windowMs - (now - oldest);
    return {
      allowed: false,
      remaining: 0,
      resetMs: Math.max(0, resetMs),
    };
  }

  record.timestamps.push(now);
  return {
    allowed: true,
    remaining: maxAttempts - record.timestamps.length,
    resetMs: windowMs,
  };
}

/**
 * Best-effort client IP for rate-limit keys. Uses the platform-set headers first
 * (Vercel sets x-real-ip / x-vercel-forwarded-for) and only the first entry of
 * x-forwarded-for, so a client cannot rotate keys by appending fake addresses.
 *
 * Note: this limiter keeps counts in memory, so on serverless hosting each
 * instance has its own counters. It slows down brute force but is not a hard cap.
 */
export function getClientIp(headers: Headers): string {
  const direct = headers.get('x-real-ip') || headers.get('x-vercel-forwarded-for');
  if (direct) return direct.split(',')[0].trim();
  const fwd = headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0].trim();
  return 'unknown';
}
