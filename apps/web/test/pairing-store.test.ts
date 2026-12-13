// FR-ONB-3 service-role pairing store over PostgREST (fetch stubbed).
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pairingStore } from "../src/lib/pairing-store";

const fetchMock = vi.fn();
beforeEach(() => {
  vi.stubEnv("SUPABASE_URL", "http://sb.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

test("FR-ONB-3 claimCode is one atomic PATCH: unused and unexpired only", async () => {
  fetchMock.mockResolvedValue(Response.json([{ user_id: "user-1" }]));
  const hash = "a".repeat(64);
  expect(await pairingStore.claimCode(hash, "2026-12-13T00:00:00.000Z")).toBe(
    "user-1",
  );
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(init.method).toBe("PATCH");
  expect(url).toContain(`code_hash=eq.${hash}`);
  expect(url).toContain("used_at=is.null");
  expect(url).toContain("expires_at=gt.2026-12-13T00%3A00%3A00.000Z");
  expect(init.headers).toMatchObject({ prefer: "return=representation" });
  expect(JSON.parse(init.body as string)).toEqual({
    used_at: "2026-12-13T00:00:00.000Z",
  });
});

test("FR-ONB-3 claimCode returns null when no row matched", async () => {
  fetchMock.mockResolvedValue(Response.json([]));
  expect(
    await pairingStore.claimCode("b".repeat(64), "2026-12-13T00:00:00.000Z"),
  ).toBeNull();
});

test("FR-ONB-3 createDevice inserts the hash and returns the id", async () => {
  fetchMock.mockResolvedValue(Response.json([{ id: "dev-9" }]));
  const row = { user_id: "user-1", name: "Laptop", token_hash: "c".repeat(64) };
  expect(await pairingStore.createDevice(row)).toBe("dev-9");
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("http://sb.test/rest/v1/devices?select=id");
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body as string)).toEqual(row);
});

test("FR-ONB-3 createDevice throws a plain error when no row comes back", async () => {
  fetchMock.mockResolvedValue(Response.json([]));
  await expect(
    pairingStore.createDevice({
      user_id: "user-1",
      name: "laptop",
      token_hash: "b".repeat(64),
    }),
  ).rejects.toThrow("device insert returned no row");
});
