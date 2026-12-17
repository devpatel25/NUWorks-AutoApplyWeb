// FR-AGT-2/3/4/6 service-role data access for /config, /jobs, /work and /heartbeat.
// Server code only (CLAUDE.md). Every query carries the user_id the device
// token mapped to; the request body never supplies one.
import type { HeartbeatRequest, JobsUploadRequest } from "@nuworks/contract";
import { rest } from "./device-store";

export type JobUpload = (typeof JobsUploadRequest)["_output"]["jobs"][number];
export type HeartbeatBody = (typeof HeartbeatRequest)["_output"];
type Row = Record<string, unknown>;
type ProjectRow = {
  repo_full_name: string | null;
  title: string;
  summary: unknown;
};

export type AgentStore = {
  config(user_id: string): Promise<{
    search_config: Row | null;
    profile: Row | null;
    projects: ProjectRow[];
  }>;
  /** Inserts only jobs not seen before, each with a new_match application. */
  insertNewJobs(
    user_id: string,
    jobs: JobUpload[],
  ): Promise<{ application_id: string; nuworks_job_id: string }[]>;
  recordHeartbeat(
    user_id: string,
    device_id: string,
    detail: HeartbeatBody,
  ): Promise<void>;
  /** FR-AGT-2: profiles.nuworks_login_requested_at for this student (null: none, or a query error). */
  loginRequestedAt(user_id: string): Promise<string | null>;
};

const eq = (user_id: string) => `user_id=eq.${encodeURIComponent(user_id)}`;
const get = async <T = Row>(path: string) =>
  (await (await rest(path)).json()) as T[];
const post = (path: string, rows: unknown, prefer: string) =>
  rest(path, {
    method: "POST",
    headers: { prefer },
    body: JSON.stringify(rows),
  });

let loginReadFailed = false; // log the soft failure once per server instance

export const agentStore: AgentStore = {
  async config(user_id) {
    const [sc, pr, projects] = await Promise.all([
      get(`search_configs?select=*&limit=1&${eq(user_id)}`),
      get(
        `profiles?select=profile_json,profile_version,transcript_added&limit=1&${eq(user_id)}`,
      ),
      get<ProjectRow>(
        `project_sources?select=repo_full_name,title,summary&source=eq.github&ticked=eq.true&${eq(user_id)}`,
      ),
    ]);
    return { search_config: sc[0] ?? null, profile: pr[0] ?? null, projects };
  },

  async insertNewJobs(user_id, jobs) {
    // One DB function = one transaction: a job and its new_match application exist together or
    // not at all, and jobs the student already has are skipped (unique user_id, nuworks_job_id).
    const res = await rest("rpc/insert_new_jobs", {
      method: "POST",
      body: JSON.stringify({ p_user_id: user_id, p_jobs: jobs }),
    });
    return (await res.json()) as {
      application_id: string;
      nuworks_job_id: string;
    }[];
  },

  async recordHeartbeat(user_id, device_id, detail) {
    // ponytail: one agent_events row per heartbeat; cleanup trims them.
    await post(
      "agent_events",
      { user_id, device_id, type: "heartbeat", detail },
      "return=minimal",
    );
    // FR-AGT-2: a live session answers the web's "Log in to NUworks" request.
    // `expired` keeps it, so the agent opens the login again.
    if (detail.nuworks_session === "ok")
      await rest(`profiles?${eq(user_id)}`, {
        method: "PATCH",
        headers: { prefer: "return=minimal" },
        body: JSON.stringify({ nuworks_login_requested_at: null }),
      });
  },

  async loginRequestedAt(user_id) {
    // Fail soft: a missing column or a blip must not turn /work into a 500.
    try {
      const rows = await get<{ nuworks_login_requested_at: string | null }>(
        `profiles?select=nuworks_login_requested_at&limit=1&${eq(user_id)}`,
      );
      return rows[0]?.nuworks_login_requested_at ?? null;
    } catch {
      if (!loginReadFailed) {
        loginReadFailed = true;
        console.error("agent-store: login request read failed"); // no detail (A09)
      }
      return null;
    }
  },
};
