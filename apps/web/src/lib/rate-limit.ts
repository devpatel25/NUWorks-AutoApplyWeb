// FR-ONB-3 / A07: about 60 requests a minute per device (fixed window).
// ponytail: in-memory, so per serverless instance and reset on cold start;
// best effort on Vercel Hobby. Upgrade path: a DB or KV counter keyed by
// device_id, once the foundation plan adds one (needs a migration, ask first).

export const createRateLimiter = ({
  limit = 60,
  windowMs = 60_000,
  now = Date.now,
  maxKeys = 10_000,
}: {
  limit?: number;
  windowMs?: number;
  now?: () => number;
  maxKeys?: number;
} = {}) => {
  // /pair keys by client IP, so unauthenticated callers can add keys: cap the map.
  const windows = new Map<string, { start: number; count: number }>();
  return {
    size: () => windows.size,
    /** null = allowed; otherwise the 429 to return. */
    check(key: string): Response | null {
      const t = now();
      let w = windows.get(key);
      if (!w || t - w.start >= windowMs) {
        if (!w && windows.size >= maxKeys) {
          for (const [k, v] of windows)
            if (t - v.start >= windowMs) windows.delete(k);
          // Still full of live windows: drop the oldest (Map keeps insertion order).
          if (windows.size >= maxKeys)
            windows.delete(windows.keys().next().value as string);
        }
        w = { start: t, count: 0 };
        windows.set(key, w);
      }
      if (++w.count <= limit) return null;
      const retry = Math.max(1, Math.ceil((w.start + windowMs - t) / 1000));
      return Response.json(
        { error: "rate_limited" },
        { status: 429, headers: { "retry-after": String(retry) } },
      );
    },
  };
};
