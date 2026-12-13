// FR-ONB-3 service-role device lookup over PostgREST (no network: fetch stubbed).
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { deviceStore } from "../src/lib/device-store";

const hash = "a".repeat(64);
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

test("FR-ONB-3 lookup queries devices by token_hash with the service key", async () => {
  const row = { id: "dev-1", user_id: "user-1", revoked_at: null };
  fetchMock.mockResolvedValue(Response.json([row]));
  expect(await deviceStore.lookup(hash)).toEqual(row);
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toBe(
    `http://sb.test/rest/v1/devices?select=id,user_id,revoked_at&limit=1&token_hash=eq.${hash}`,
  );
  expect(init.headers).toMatchObject({
    apikey: "service-key",
    authorization: "Bearer service-key",
  });
});

test("FR-ONB-3 lookup returns null for an unknown hash", async () => {
  fetchMock.mockResolvedValue(Response.json([]));
  expect(await deviceStore.lookup(hash)).toBeNull();
});

test("FR-ONB-3 falls back to NEXT_PUBLIC_SUPABASE_URL", async () => {
  vi.stubEnv("SUPABASE_URL", undefined);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://pub.test");
  fetchMock.mockResolvedValue(Response.json([]));
  await deviceStore.lookup(hash);
  expect(fetchMock.mock.calls[0]?.[0]).toMatch(
    /^http:\/\/pub\.test\/rest\/v1\//,
  );
});

test("FR-ONB-3 touch patches last_seen_at for that device only", async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  await deviceStore.touch!("dev-1");
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  expect(url).toBe("http://sb.test/rest/v1/devices?id=eq.dev-1");
  expect(init.method).toBe("PATCH");
  expect(Object.keys(JSON.parse(init.body as string))).toEqual([
    "last_seen_at",
  ]);
});

test("FR-ONB-3 A09 errors carry the status only, never the hash or key", async () => {
  fetchMock.mockResolvedValue(new Response("db says no", { status: 503 }));
  const err = await deviceStore.lookup(hash).catch((e: Error) => e);
  expect((err as Error).message).toBe("supabase query failed: 503");
});

test("FR-ONB-3 missing env fails closed without calling fetch", async () => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", undefined);
  await expect(deviceStore.lookup(hash)).rejects.toThrow(
    "supabase env missing",
  );
  expect(fetchMock).not.toHaveBeenCalled();
});
