// FR-ONB-3 / A07: about 60 requests a minute per device (fixed window).
// ponytail: in-memory, so per serverless instance and reset on cold start;
// best effort on Vercel Hobby. Upgrade path: a DB or KV counter keyed by
// device_id, once the foundation plan adds one (needs a migration, ask first).

export const createRateLimiter = ({
  limit = 60,
  windowMs = 60_000,
  now = Date.now,
}: { limit?: number; windowMs?: number; now?: () => number } = {}) => {
  // Keys are authenticated device ids only, so the map is bounded by devices.
  const windows = new Map<string, { start: number; count: number }>();
  return {
    /** null = allowed; otherwise the 429 to return. */
    check(key: string): Response | null {
      const t = now();
      let w = windows.get(key);
      if (!w || t - w.start >= windowMs) {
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
