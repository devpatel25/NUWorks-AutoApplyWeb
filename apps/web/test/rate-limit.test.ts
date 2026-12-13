// FR-ONB-3 / FR-AGT-6 / A07: ~60 requests a minute per device.
// API (to implement): src/lib/rate-limit.ts
//   createRateLimiter({ limit = 60, windowMs = 60_000, now = Date.now })
//   -> { check(key: string): Response | null }   (null = allowed; Response = 429)
import { expect, test } from "vitest";
import { createRateLimiter } from "../src/lib/rate-limit";

const make = () => {
  let t = 1_000_000;
  const limiter = createRateLimiter({ now: () => t });
  return { limiter, advance: (ms: number) => (t += ms) };
};

test("FR-ONB-3 61st request within 60s is 429 with Retry-After", async () => {
  const { limiter } = make();
  for (let i = 0; i < 60; i++) expect(limiter.check("dev-1")).toBeNull();
  const res = limiter.check("dev-1");
  expect(res).toBeInstanceOf(Response);
  expect(res!.status).toBe(429);
  expect(await res!.json()).toEqual({ error: "rate_limited" });
  const retry = Number(res!.headers.get("retry-after"));
  expect(Number.isInteger(retry)).toBe(true);
  expect(retry).toBeGreaterThanOrEqual(1);
  expect(retry).toBeLessThanOrEqual(60);
});

test("FR-ONB-3 a different device is unaffected", () => {
  const { limiter } = make();
  for (let i = 0; i < 61; i++) limiter.check("dev-1");
  expect(limiter.check("dev-2")).toBeNull();
});

test("FR-ONB-3 the window resets after 60s", () => {
  const { limiter, advance } = make();
  for (let i = 0; i < 61; i++) limiter.check("dev-1");
  expect(limiter.check("dev-1")?.status).toBe(429);
  advance(60_001);
  expect(limiter.check("dev-1")).toBeNull();
});

test("FR-ONB-3 custom limit is honoured", () => {
  const limiter = createRateLimiter({ limit: 2, now: () => 0 });
  expect(limiter.check("d")).toBeNull();
  expect(limiter.check("d")).toBeNull();
  expect(limiter.check("d")?.status).toBe(429);
});

test("FR-ONB-3 unauthenticated keys cannot grow the map without bound", () => {
  let t = 1_000_000;
  const limiter = createRateLimiter({ maxKeys: 3, now: () => t });
  for (const k of ["a", "b", "c"]) limiter.check(k);
  expect(limiter.size()).toBe(3);
  t += 61_000; // all windows expired: swept on the next insert
  limiter.check("d");
  expect(limiter.size()).toBe(1);
  for (const k of ["e", "f", "g", "h"]) limiter.check(k); // live windows: oldest evicted
  expect(limiter.size()).toBeLessThanOrEqual(3);
});
