const buckets = new Set();
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const entries of buckets) {
    for (const [key, bucket] of entries) {
      if (bucket.resetAt <= now) entries.delete(key);
    }
  }
}, 60_000);
cleanupTimer.unref();

export function createRateLimit({
  windowMs,
  limit,
  message = 'Too many requests. Please try again later.'
}) {
  if (!Number.isFinite(windowMs) || windowMs < 1 || !Number.isInteger(limit) || limit < 1) {
    throw new Error('Rate limits require a positive windowMs and integer limit.');
  }
  const entries = new Map();
  buckets.add(entries);

  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    let bucket = entries.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      entries.set(key, bucket);
    }
    bucket.count += 1;
    res.set('RateLimit-Limit', String(limit));
    res.set('RateLimit-Remaining', String(Math.max(0, limit - bucket.count)));
    if (bucket.count > limit) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({ message });
    }
    return next();
  };
}
