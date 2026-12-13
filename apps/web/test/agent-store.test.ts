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

test("FR-AGT-3 insertNewJobs inserts jobs ignoring duplicates, then one new_match application per new job", async () => {
  fetchMock
    .mockResolvedValueOnce(
      Response.json([{ id: "job-1", nuworks_job_id: hex(1) }]),
    )
    .mockResolvedValueOnce(Response.json([{ id: "app-1", job_id: "job-1" }]));
  const out = await agentStore.insertNewJobs("user-1", [job(1), job(2)]);
  expect(out).toEqual([{ application_id: "app-1", nuworks_job_id: hex(1) }]);
  const jobsCall = at(0);
  const appsCall = at(1);
  expect(jobsCall.url).toContain("/jobs?on_conflict=user_id,nuworks_job_id");
  expect(
    String(
      jobsCall.init.headers &&
        (jobsCall.init.headers as Record<string, string>).prefer,
    ),
  ).toMatch(
    /resolution=ignore-duplicates.*return=representation|return=representation.*resolution=ignore-duplicates/,
  );
  const rows = JSON.parse(String(jobsCall.init.body)) as Record<
    string,
    unknown
  >[];
  expect(rows).toHaveLength(2);
  for (const r of rows) expect(r.user_id).toBe("user-1");
  expect(rows[0]).toMatchObject({
    nuworks_job_id: hex(1),
    deadline: null,
    manual_reason: null,
  });
  expect(appsCall.url).toContain("/applications?on_conflict=user_id,job_id");
  expect(JSON.parse(String(appsCall.init.body))).toEqual([
    { user_id: "user-1", job_id: "job-1" },
  ]);
});

test("FR-AGT-3 insertNewJobs with only duplicates creates no applications", async () => {
  fetchMock.mockResolvedValueOnce(Response.json([]));
  expect(await agentStore.insertNewJobs("user-1", [job(1)])).toEqual([]);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("FR-AGT-3 insertNewJobs removes the jobs it just inserted when the applications insert fails", async () => {
  fetchMock
    .mockResolvedValueOnce(
      Response.json([{ id: "job-1", nuworks_job_id: hex(1) }]),
    )
    .mockResolvedValueOnce(new Response("boom", { status: 500 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(agentStore.insertNewJobs("user-1", [job(1)])).rejects.toThrow();
  const del = at(2);
  expect(del.init.method).toBe("DELETE");
  expect(del.url).toContain("/jobs?");
  expect(del.url).toContain("user_id=eq.user-1");
  expect(del.url).toContain("id=in.(job-1)");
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
