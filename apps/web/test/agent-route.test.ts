// FR-ONB-3 withDevice route wrapper: 401 -> 429 -> 400 -> handler.
// API (to implement): src/lib/agent-route.ts
//   makeWithDevice({ lookup, limiter }) -> withDevice
//   withDevice({ body?: ZodSchema }, handler) -> (req, ctx?) => Promise<Response>
//   handler({ user_id, device_id, body, req, ctx })
// Real `withDevice` export = makeWithDevice bound to the service-role lookup.
import { randomBytes } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { HeartbeatRequest } from "@nuworks/contract";
import { makeWithDevice } from "../src/lib/agent-route";
import { createRateLimiter } from "../src/lib/rate-limit";

const token = randomBytes(32).toString("hex");
const row = { id: "dev-1", user_id: "user-1", revoked_at: null };
const setup = (r: typeof row | null = row, limit = 60) =>
  makeWithDevice({
    lookup: async () => r,
    limiter: createRateLimiter({ limit, now: () => 0 }),
  });
const call = (
  route: (req: Request, ctx?: unknown) => Promise<Response>,
  body?: string,
  auth: string | null = `Bearer ${token}`,
  ctx?: unknown,
) =>
  route(
    new Request("http://localhost/api/agent/v1/heartbeat", {
      method: body === undefined ? "GET" : "POST",
      headers: auth ? { authorization: auth } : {},
      body,
    }),
    ctx,
  );
const hb = {
  last_scrape_at: null,
  version: "0.1.0",
  nuworks_session: "ok",
};

afterEach(() => vi.restoreAllMocks());

test("FR-ONB-3 no body schema (GET /config, POST /session) reaches handler", async () => {
  const handler = vi.fn(async (a: { user_id: string; device_id: string }) =>
    Response.json({ u: a.user_id, d: a.device_id }),
  );
  const res = await call(setup()({}, handler));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ u: "user-1", d: "dev-1" });
});

test("FR-ONB-3 bad token is 401 and handler never runs", async () => {
  const handler = vi.fn(async () => Response.json({}));
  const res = await call(setup(null)({}, handler));
  expect(res.status).toBe(401);
  expect(await res.json()).toEqual({ error: "unauthorized" });
  expect(handler).not.toHaveBeenCalled();
});

test("FR-ONB-3 valid body reaches handler typed, with user_id from the device row", async () => {
  const handler = vi.fn(async () => Response.json({ ok: true }));
  const res = await call(
    setup()({ body: HeartbeatRequest }, handler),
    JSON.stringify(hb),
  );
  expect(res.status).toBe(200);
  expect(handler).toHaveBeenCalledTimes(1);
  const arg = (handler.mock.calls[0] as unknown[])[0] as Record<
    string,
    unknown
  >;
  expect(arg.body).toEqual(hb);
  expect(arg.user_id).toBe("user-1");
  expect(arg.device_id).toBe("dev-1");
});

test("FR-ONB-3 invalid JSON is 400 invalid_json", async () => {
  const handler = vi.fn(async () => Response.json({}));
  const res = await call(setup()({ body: HeartbeatRequest }, handler), "{oops");
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: "invalid_json" });
  expect(handler).not.toHaveBeenCalled();
});

test("FR-ONB-3 schema failure is 400 with field_errors per field", async () => {
  const res = await call(
    setup()({ body: HeartbeatRequest }, async () => Response.json({})),
    JSON.stringify({ ...hb, nuworks_session: "maybe", version: undefined }),
  );
  expect(res.status).toBe(400);
  const j = await res.json();
  expect(j.error).toBe("invalid_request");
  expect(Object.keys(j.field_errors).sort()).toEqual([
    "nuworks_session",
    "version",
  ]);
});

test("FR-ONB-3 body with user_id (unknown key) is rejected 400 and handler never sees it", async () => {
  const handler = vi.fn(async () => Response.json({}));
  const res = await call(
    setup()({ body: HeartbeatRequest }, handler),
    JSON.stringify({ ...hb, user_id: "someone-else" }),
  );
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe("invalid_request");
  expect(handler).not.toHaveBeenCalled();
});

test("FR-ONB-3 401 beats 400: bad body with bad token is 401", async () => {
  const res = await call(
    setup(null)({ body: HeartbeatRequest }, async () => Response.json({})),
    "{oops",
  );
  expect(res.status).toBe(401);
});

test("FR-ONB-3 429 beats body parse, and counts only authenticated requests", async () => {
  const handler = vi.fn(async () => Response.json({}));
  const route = setup(row, 1)({ body: HeartbeatRequest }, handler);
  expect((await call(route, JSON.stringify(hb))).status).toBe(200);
  const res = await call(route, "{oops"); // would be 400 if parsed first
  expect(res.status).toBe(429);
  expect(res.headers.get("retry-after")).toBeTruthy();
});

test("FR-ONB-3 unauthenticated requests do not consume the rate limit", async () => {
  const route = setup(row, 1)({}, async () => Response.json({}));
  for (let i = 0; i < 5; i++)
    expect((await call(route, undefined, null)).status).toBe(401);
  expect((await call(route)).status).toBe(200);
});

test("FR-ONB-3 route ctx (params) is passed through to the handler", async () => {
  const handler = vi.fn(async () => Response.json({}));
  const ctx = { params: Promise.resolve({ id: "app-1" }) };
  await call(setup()({}, handler), undefined, `Bearer ${token}`, ctx);
  expect(
    ((handler.mock.calls[0] as unknown[])[0] as { ctx: unknown }).ctx,
  ).toBe(ctx);
});

test("FR-ONB-3 unhandled handler error is a generic 500; nothing logged, no leaks", async () => {
  const spies = (["log", "error", "warn", "info", "debug"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
  const res = await call(
    setup()({ body: HeartbeatRequest }, async () => {
      throw new Error(`boom ${token} jordan@northeastern.edu`);
    }),
    JSON.stringify(hb),
  );
  expect(res.status).toBe(500);
  const text = await res.text();
  expect(JSON.parse(text)).toEqual({ error: "internal_error" });
  expect(text).not.toContain(token);
  expect(text).not.toContain("northeastern");
  for (const s of spies) expect(s).not.toHaveBeenCalled();
});

test("FR-ONB-3 A09 failure paths log nothing", async () => {
  const spies = (["log", "error", "warn", "info", "debug"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
  const route = setup()({ body: HeartbeatRequest }, async () =>
    Response.json({}),
  );
  await call(route, "{oops");
  await call(route, JSON.stringify({ ...hb, user_id: "x" }));
  await call(route, JSON.stringify(hb), "Bearer nope-but-null");
  for (const s of spies) expect(s).not.toHaveBeenCalled();
});
