// FR-AGT-3/4/6 service-role data access for /config, /jobs and /heartbeat.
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
    // ignore-duplicates + return=representation returns only the new rows.
    const inserted = (await (
      await post(
        "jobs?on_conflict=user_id,nuworks_job_id",
        jobs.map((j) => ({ ...j, user_id })),
        "resolution=ignore-duplicates,return=representation",
      )
    ).json()) as { id: string; nuworks_job_id: string }[];
    if (inserted.length === 0) return [];
    try {
      const apps = (await (
        await post(
          "applications?on_conflict=user_id,job_id",
          inserted.map((j) => ({ user_id, job_id: j.id })),
          "resolution=ignore-duplicates,return=representation",
        )
      ).json()) as { id: string; job_id: string }[];
      const byJob = new Map(apps.map((a) => [a.job_id, a.id]));
      return inserted.flatMap((j) => {
        const application_id = byJob.get(j.id);
        return application_id
          ? [{ application_id, nuworks_job_id: j.nuworks_job_id }]
          : [];
      });
    } catch (e) {
      // ponytail: PostgREST has no transaction across tables; undo the job
      // rows so a retry is not reported as duplicates with no application.
      // A DB function would make this atomic (needs a migration).
      await rest(
        `jobs?${eq(user_id)}&id=in.(${inserted.map((j) => j.id).join(",")})`,
        { method: "DELETE", headers: { prefer: "return=minimal" } },
      ).catch(() => undefined);
      throw e;
    }
  },

  async recordHeartbeat(user_id, device_id, detail) {
    // ponytail: one agent_events row per heartbeat; cleanup trims them.
    await post(
      "agent_events",
      { user_id, device_id, type: "heartbeat", detail },
      "return=minimal",
    );
  },
};
