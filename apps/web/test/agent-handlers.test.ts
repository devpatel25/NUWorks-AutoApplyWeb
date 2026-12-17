// FR-AGT-3 / FR-AGT-4 / FR-AGT-6 handlers behind GET /config, POST /jobs,
// POST /heartbeat. API (to implement): src/lib/agent-handlers.ts
//   getConfig(store, user_id), uploadJobs(store, user_id, body),
//   recordHeartbeat(store, { user_id, device_id }, body) -> Promise<Response>
// The store (src/lib/agent-store.ts type AgentStore) is faked here; the
// PostgREST implementation is tested in agent-store.test.ts.
import { expect, test, vi } from "vitest";
import {
  ConfigResponse,
  HeartbeatRequest,
  JobsUploadRequest,
  JobsUploadResponse,
  OkResponse,
} from "@nuworks/contract";
import { makeWithDevice } from "../src/lib/agent-route";
import {
  getConfig,
  recordHeartbeat,
  uploadJobs,
} from "../src/lib/agent-handlers";
import type { AgentStore } from "../src/lib/agent-store";
import { createRateLimiter } from "../src/lib/rate-limit";

const store = (over: Partial<AgentStore> = {}): AgentStore => ({
  config: async () => ({ search_config: null, profile: null, projects: [] }),
  insertNewJobs: async () => [],
  recordHeartbeat: async () => {},
  loginRequestedAt: async () => null,
  ...over,
});

const hex = (n: number) => n.toString(16).padStart(32, "0");
const job = (n: number) => ({
  nuworks_job_id: hex(n),
  title: "Software Engineer Co-op",
  employer: "Fictional Corp",
  location: "Boston, MA",
  deadline: null,
  postdate: "2026-12-01T00:00:00Z",
  description: "Build things.",
  url: `https://northeastern-csm.symplicity.com/students/app/jobs/detail/${n}`,
  score: 80,
  matched_terms: ["python"],
  required_docs: ["resume"] as ("resume" | "cover_letter")[],
  manual_reason: null,
});

// --- GET /config ---
test("FR-AGT-4 getConfig defaults when the student has no rows yet, and parses as ConfigResponse", async () => {
  const res = await getConfig(store(), "user-1");
  expect(res.status).toBe(200);
  const body = ConfigResponse.parse(await res.json());
  expect(body.search_config.posted_within_days).toBe(30);
  expect(body.search_config.check_interval_min).toBe(30);
  expect(body.search_config.exclude_keywords).toEqual([]);
  expect(body.search_config.quiet_hours).toBeNull();
  expect(body.profile).toEqual({});
  expect(body.projects).toEqual([]);
  expect(body.transcript_added).toBe(false);
});

test("FR-AGT-4 getConfig maps stored rows, nulls become empty arrays, and reads only for the device's user", async () => {
  const config = vi.fn(async () => ({
    search_config: {
      nuworks_filters: { cycle: "spring" },
      filter_version: 3,
      posted_within_days: 14,
      exclude_keywords: null,
      exclude_companies: ["Evil Inc"],
      coop_cycle: "Spring 2027",
      check_interval_min: 45,
      quiet_hours: { start: "22:00", end: "07:00" },
    },
    profile: {
      profile_json: { name: "Demo" },
      profile_version: 4,
      transcript_added: true,
    },
    projects: [
      {
        repo_full_name: "demo/repo",
        title: "Repo",
        summary: {
          description: "A repo",
          readme_excerpt: "readme",
          languages: ["Python"],
          topics: [],
          first_commit_at: "2026-01-01T00:00:00Z",
          last_commit_at: "2026-02-01T00:00:00Z",
        },
      },
    ],
  }));
  const res = await getConfig(store({ config }), "user-1");
  expect(config).toHaveBeenCalledWith("user-1");
  const body = ConfigResponse.parse(await res.json());
  expect(body.search_config).toMatchObject({
    filter_version: 3,
    posted_within_days: 14,
    exclude_keywords: [],
    exclude_companies: ["Evil Inc"],
    check_interval_min: 45,
    quiet_hours: { start: "22:00", end: "07:00" },
  });
  expect(body.profile).toEqual({ name: "Demo" });
  expect(body.profile_version).toBe(4);
  expect(body.transcript_added).toBe(true);
  expect(body.projects).toHaveLength(1);
  expect(body.projects[0]).toMatchObject({ repo_full_name: "demo/repo" });
});

test("FR-AGT-4 getConfig sends only contract columns of search_config", async () => {
  const res = await getConfig(
    store({
      config: async () => ({
        search_config: {
          user_id: "user-1",
          cycle_nudged_at: "2026-12-01T00:00:00Z",
          updated_at: "2026-12-02T00:00:00Z",
          posted_within_days: 14,
        },
        profile: null,
        projects: [],
      }),
    }),
    "user-1",
  );
  const sc = (await res.json()).search_config;
  expect(sc.posted_within_days).toBe(14);
  expect(sc).not.toHaveProperty("user_id");
  expect(sc).not.toHaveProperty("cycle_nudged_at");
  expect(sc).not.toHaveProperty("updated_at");
});

test("FR-AGT-4 getConfig never sends a body that fails ConfigResponse: generic 500", async () => {
  const res = await getConfig(
    store({
      config: async () => ({
        search_config: { posted_within_days: 99 },
        profile: null,
        projects: [],
      }),
    }),
    "user-1",
  );
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ error: "internal_error" });
});

test("FR-AGT-4 getConfig drops project rows that do not fit the contract (manual entries have no commit dates)", async () => {
  const res = await getConfig(
    store({
      config: async () => ({
        search_config: null,
        profile: null,
        projects: [{ repo_full_name: null, title: "Manual", summary: {} }],
      }),
    }),
    "user-1",
  );
  expect(ConfigResponse.parse(await res.json()).projects).toEqual([]);
});

// --- POST /jobs ---
test("FR-AGT-3 uploadJobs returns new application ids as created and already-seen ids as duplicates", async () => {
  const insertNewJobs = vi.fn(async () => [
    {
      application_id: "11111111-1111-4111-8111-111111111111",
      nuworks_job_id: hex(1),
    },
  ]);
  const jobs = [job(1), job(2)];
  const res = await uploadJobs(store({ insertNewJobs }), "user-1", {
    jobs,
    silent: false,
  });
  expect(insertNewJobs).toHaveBeenCalledWith("user-1", jobs);
  expect(JobsUploadResponse.parse(await res.json())).toEqual({
    created: ["11111111-1111-4111-8111-111111111111"],
    duplicates: [hex(2)],
  });
});

test("FR-AGT-3 uploadJobs with an empty batch does not touch the store", async () => {
  const insertNewJobs = vi.fn(async () => []);
  const res = await uploadJobs(store({ insertNewJobs }), "user-1", {
    jobs: [],
    silent: true,
  });
  expect(insertNewJobs).not.toHaveBeenCalled();
  expect(await res.json()).toEqual({ created: [], duplicates: [] });
});

// --- POST /heartbeat ---
test("FR-AGT-6 recordHeartbeat stores one event for the device and answers ok", async () => {
  const rec = vi.fn(async () => {});
  const body = {
    last_scrape_at: "2026-12-13T10:00:00Z",
    version: "0.1.0",
    nuworks_session: "expired" as const,
  };
  const res = await recordHeartbeat(
    store({ recordHeartbeat: rec }),
    { user_id: "user-1", device_id: "dev-1" },
    body,
  );
  expect(rec).toHaveBeenCalledWith("user-1", "dev-1", body);
  expect(OkResponse.parse(await res.json())).toEqual({ ok: true });
});

// --- wiring through the D1 wrapper ---
const token = "t".repeat(64);
const wrapped = () =>
  makeWithDevice({
    lookup: async () => ({ id: "dev-1", user_id: "user-1", revoked_at: null }),
    limiter: createRateLimiter({ limit: 60, now: () => 0 }),
  });
const post = (route: (r: Request) => Promise<Response>, body: unknown) =>
  route(
    new Request("http://localhost/api/agent/v1/jobs", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    }),
  );

test("FR-AGT-3 /jobs rejects a user_id key, a foreign url host and an unknown key with 400, store untouched", async () => {
  const insertNewJobs = vi.fn(async () => []);
  const s = store({ insertNewJobs });
  const route = wrapped()({ body: JobsUploadRequest }, ({ user_id, body }) =>
    uploadJobs(s, user_id, body),
  );
  const bad = [
    { jobs: [job(1)], silent: false, user_id: "someone-else" },
    { jobs: [{ ...job(1), url: "https://evil.example/x" }], silent: false },
    { jobs: [{ ...job(1), extra: 1 }], silent: false },
  ];
  for (const b of bad) expect((await post(route, b)).status).toBe(400);
  expect(insertNewJobs).not.toHaveBeenCalled();
});

test("FR-AGT-6 /heartbeat takes user and device from the token, never the body", async () => {
  const rec = vi.fn(async () => {});
  const s = store({ recordHeartbeat: rec });
  const route = wrapped()({ body: HeartbeatRequest }, ({ body, ...who }) =>
    recordHeartbeat(s, who, body),
  );
  const hb = { last_scrape_at: null, version: "0.1.0", nuworks_session: "ok" };
  expect((await post(route, { ...hb, user_id: "x" })).status).toBe(400);
  expect((await post(route, hb)).status).toBe(200);
  expect(rec).toHaveBeenCalledWith("user-1", "dev-1", hb);
});

test("FR-AGT-3 uploadJobs: the same id twice in one batch is created once and not a duplicate", async () => {
  const res = await uploadJobs(
    store({
      insertNewJobs: async () => [
        { application_id: "app-1", nuworks_job_id: hex(1) },
      ],
    }),
    "user-1",
    { jobs: [job(1), job(1)], silent: false },
  );
  expect(await res.json()).toEqual({ created: ["app-1"], duplicates: [] });
});

test("FR-AGT-4 getConfig: a project summary cannot override repo_full_name or title", async () => {
  const res = await getConfig(
    store({
      config: async () => ({
        search_config: null,
        profile: null,
        projects: [
          {
            repo_full_name: "demo/repo",
            title: "Repo",
            summary: {
              repo_full_name: "evil/other",
              title: "Hijacked",
              description: "A repo",
              readme_excerpt: "r",
              languages: [],
              topics: [],
              first_commit_at: "2026-01-01T00:00:00Z",
              last_commit_at: "2026-02-01T00:00:00Z",
            },
          },
        ],
      }),
    }),
    "user-1",
  );
  const [p] = (await res.json()).projects;
  expect(p).toMatchObject({ repo_full_name: "demo/repo", title: "Repo" });
});
