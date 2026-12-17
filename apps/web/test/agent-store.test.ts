// FR-AGT-3 / FR-AGT-4 / FR-AGT-6 service-role PostgREST store (fetch stubbed).
// API (to implement): src/lib/agent-store.ts exports `agentStore: AgentStore`
//   config(user_id), insertNewJobs(user_id, jobs), recordHeartbeat(user_id, device_id, body).
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { agentStore } from "../src/lib/agent-store";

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

const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: url as string,
    init: (init ?? {}) as RequestInit,
  }));
const at = (i: number) => {
  const c = calls()[i];
  if (!c) throw new Error(`no fetch call ${i}`);
  return c;
};
const hex = (n: number) => n.toString(16).padStart(32, "0");
const job = (n: number) => ({
  nuworks_job_id: hex(n),
  title: "T",
  employer: "E",
  location: "L",
  deadline: null,
  postdate: "2026-12-01T00:00:00Z",
  description: "D",
  url: "https://northeastern-csm.symplicity.com/x",
  score: 70,
  matched_terms: ["a"],
  required_docs: ["resume"] as "resume"[],
  manual_reason: null,
});

test("FR-AGT-4 config reads search_configs, profiles and ticked github projects, all scoped to the user", async () => {
  fetchMock.mockImplementation(async (url: string) =>
    Response.json(
      url.includes("/profiles") || url.includes("/search_configs")
        ? [{ k: 1 }]
        : [],
    ),
  );
  const out = await agentStore.config("user-1");
  expect(out.search_config).toEqual({ k: 1 });
  expect(out.profile).toEqual({ k: 1 });
  expect(out.projects).toEqual([]);
  const urls = calls().map((c) => c.url);
  expect(urls).toHaveLength(3);
  for (const u of urls) expect(u).toContain("user_id=eq.user-1");
  expect(urls.find((u) => u.includes("/project_sources"))).toContain(
    "source=eq.github",
  );
  expect(urls.find((u) => u.includes("/project_sources"))).toContain(
    "ticked=eq.true",
  );
});

test("FR-AGT-3 insertNewJobs is one rpc to insert_new_jobs with the user id from the token", async () => {
  fetchMock.mockResolvedValueOnce(
    Response.json([{ application_id: "app-1", nuworks_job_id: hex(1) }]),
  );
  const out = await agentStore.insertNewJobs("user-1", [job(1), job(2)]);
  expect(out).toEqual([{ application_id: "app-1", nuworks_job_id: hex(1) }]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const c = at(0);
  expect(c.url).toContain("/rpc/insert_new_jobs");
  expect(c.init.method).toBe("POST");
  const body = JSON.parse(String(c.init.body)) as {
    p_user_id: string;
    p_jobs: Record<string, unknown>[];
  };
  expect(body.p_user_id).toBe("user-1");
  expect(body.p_jobs).toHaveLength(2);
  expect(body.p_jobs[0]).toMatchObject({
    nuworks_job_id: hex(1),
    deadline: null,
    manual_reason: null,
  });
  for (const j of body.p_jobs) expect(j).not.toHaveProperty("user_id");
});

test("FR-AGT-3 insertNewJobs with only duplicates returns nothing", async () => {
  fetchMock.mockResolvedValueOnce(Response.json([]));
  expect(await agentStore.insertNewJobs("user-1", [job(1)])).toEqual([]);
});

test("FR-AGT-3 insertNewJobs failure throws and never issues a compensating DELETE", async () => {
  fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500 }));
  await expect(agentStore.insertNewJobs("user-1", [job(1)])).rejects.toThrow();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  for (const [, init] of fetchMock.mock.calls as [string, RequestInit][])
    expect(init.method).not.toBe("DELETE");
});

test("FR-AGT-6 recordHeartbeat appends a heartbeat agent_event for the device", async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 201 }));
  const detail = {
    last_scrape_at: null,
    version: "0.1.0",
    nuworks_session: "ok" as const,
  };
  await agentStore.recordHeartbeat("user-1", "dev-1", detail);
  const c = at(0);
  expect(c.url).toContain("/agent_events");
  expect(c.init.method).toBe("POST");
  expect(JSON.parse(String(c.init.body))).toEqual({
    user_id: "user-1",
    device_id: "dev-1",
    type: "heartbeat",
    detail,
  });
});

test("FR-AGT-2 loginRequestedAt returns the stored timestamp or null, scoped to the user", async () => {
  fetchMock.mockResolvedValueOnce(
    Response.json([
      { nuworks_login_requested_at: "2026-12-16T10:00:00+00:00" },
    ]),
  );
  expect(await agentStore.loginRequestedAt("user-1")).toBe(
    "2026-12-16T10:00:00+00:00",
  );
  const c = at(0);
  expect(c.url).toContain("/profiles");
  expect(c.url).toContain("nuworks_login_requested_at");
  expect(c.url).toContain("user_id=eq.user-1");
  fetchMock.mockResolvedValueOnce(
    Response.json([{ nuworks_login_requested_at: null }]),
  );
  expect(await agentStore.loginRequestedAt("user-1")).toBeNull();
  fetchMock.mockResolvedValueOnce(Response.json([]));
  expect(await agentStore.loginRequestedAt("user-1")).toBeNull();
});

test("FR-AGT-2 loginRequestedAt fails soft: null on a query error, logged once without detail", async () => {
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  fetchMock.mockResolvedValue(new Response("secret a@b.edu", { status: 500 }));
  expect(await agentStore.loginRequestedAt("user-1")).toBeNull();
  expect(await agentStore.loginRequestedAt("user-1")).toBeNull();
  expect(err).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(err.mock.calls)).not.toContain("secret");
  err.mockRestore();
});

test("FR-AGT-2 heartbeat ok clears nuworks_login_requested_at for the token user only", async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  await agentStore.recordHeartbeat("user-1", "dev-1", {
    last_scrape_at: null,
    version: "0.1.0",
    nuworks_session: "ok",
  });
  const patch = calls().find((c) => c.init.method === "PATCH");
  expect(patch?.url).toContain("/profiles");
  expect(patch?.url).toContain("user_id=eq.user-1");
  expect(JSON.parse(String(patch?.init.body))).toEqual({
    nuworks_login_requested_at: null,
  });
  expect(calls().some((c) => c.url.includes("/agent_events"))).toBe(true);
});

test("FR-AGT-2 heartbeat expired does not clear the login request", async () => {
  fetchMock.mockResolvedValue(new Response(null, { status: 201 }));
  await agentStore.recordHeartbeat("user-1", "dev-1", {
    last_scrape_at: null,
    version: "0.1.0",
    nuworks_session: "expired",
  });
  expect(calls().some((c) => c.init.method === "PATCH")).toBe(false);
  expect(calls().some((c) => c.url.includes("/agent_events"))).toBe(true);
});
