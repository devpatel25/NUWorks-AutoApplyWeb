// FR-ONB-3 authenticateDevice: Bearer device token -> {user_id, device_id}.
// API (to implement): src/lib/agent-auth.ts
//   hashDeviceToken(token): string  (sha256 hex)
//   authenticateDevice(req, { lookup(hash) => Promise<{id,user_id,revoked_at}|null>, touch?(id) }) => {user_id, device_id} | Response
import { createHash, randomBytes } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import { authenticateDevice, hashDeviceToken } from "../src/lib/agent-auth";

const token = randomBytes(32).toString("hex");
const row = {
  id: "dev-1",
  user_id: "user-1",
  revoked_at: null as string | null,
};
const req = (auth?: string) =>
  new Request("http://localhost/api/agent/v1/config", {
    headers: auth === undefined ? {} : { authorization: auth },
  });
const lookupOf = (r: typeof row | null) =>
  vi.fn<(hash: string) => Promise<typeof row | null>>(async () => r);

afterEach(() => vi.restoreAllMocks());

test("FR-ONB-3 missing, Basic, empty and malformed Authorization all give 401", async () => {
  const lookup = lookupOf(row);
  for (const h of [
    undefined,
    "Basic abc",
    "Bearer",
    "Bearer ",
    "Bearer  ",
    `Bearer  ${token}`, // two spaces
    `Bearer ${token} extra`,
    token, // no scheme
  ]) {
    const out = await authenticateDevice(req(h), { lookup });
    expect(out).toBeInstanceOf(Response);
    expect((out as Response).status).toBe(401);
  }
  expect(lookup).not.toHaveBeenCalled();
});

test("FR-ONB-3 scheme is case-insensitive", async () => {
  const out = await authenticateDevice(req(`bEaReR ${token}`), {
    lookup: lookupOf(row),
  });
  expect(out).toEqual({ user_id: "user-1", device_id: "dev-1" });
});

test("FR-ONB-3 unknown, revoked and malformed give the identical 401 body", async () => {
  const bodies: string[] = [];
  for (const [auth, r] of [
    [undefined, row],
    [`Bearer ${token}`, null],
    [`Bearer ${token}`, { ...row, revoked_at: "2026-12-01T00:00:00Z" }],
  ] as const) {
    const out = (await authenticateDevice(req(auth), {
      lookup: lookupOf(r),
    })) as Response;
    expect(out.status).toBe(401);
    bodies.push(await out.text());
  }
  expect(JSON.parse(bodies[0] ?? "")).toEqual({ error: "unauthorized" });
  expect(new Set(bodies).size).toBe(1);
});

test("FR-ONB-3 valid token: ids come from the devices row; lookup gets sha256, never the raw token", async () => {
  const lookup = lookupOf(row);
  const out = await authenticateDevice(req(`Bearer ${token}`), { lookup });
  expect(out).toEqual({ user_id: "user-1", device_id: "dev-1" });
  const arg = lookup.mock.calls[0]?.[0];
  expect(arg).toBe(createHash("sha256").update(token).digest("hex"));
  expect(arg).not.toBe(token);
});

test("FR-ONB-3 user_id is taken only from the devices row, not headers or query", async () => {
  const r = new Request("http://localhost/x?user_id=evil", {
    headers: { authorization: `Bearer ${token}`, "x-user-id": "evil" },
  });
  expect(await authenticateDevice(r, { lookup: lookupOf(row) })).toEqual({
    user_id: "user-1",
    device_id: "dev-1",
  });
});

test("FR-ONB-3 hashDeviceToken is deterministic, 64 hex, distinct per token", () => {
  const a = hashDeviceToken(token);
  expect(a).toMatch(/^[0-9a-f]{64}$/);
  expect(hashDeviceToken(token)).toBe(a);
  expect(hashDeviceToken(token + "x")).not.toBe(a);
});

test("FR-ONB-3 touch (last_seen_at) failure does not break auth", async () => {
  const touch = vi.fn(async () => {
    throw new Error("db down");
  });
  const out = await authenticateDevice(req(`Bearer ${token}`), {
    lookup: lookupOf(row),
    touch,
  });
  expect(out).toEqual({ user_id: "user-1", device_id: "dev-1" });
});

test("FR-ONB-3 A09 nothing is logged on failure paths", async () => {
  const spies = (["log", "error", "warn", "info", "debug"] as const).map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {}),
  );
  await authenticateDevice(req(`Bearer ${token}`), { lookup: lookupOf(null) });
  await authenticateDevice(req("Basic x"), { lookup: lookupOf(row) });
  for (const s of spies) expect(s).not.toHaveBeenCalled();
});
