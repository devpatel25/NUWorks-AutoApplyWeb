// FR-AGT-3/4/6 handlers for GET /config, POST /jobs and POST /heartbeat.
// Wire with withDevice: user_id and device_id come from the token (FR-ONB-3).
import { ConfigResponse } from "@nuworks/contract";
import type { AgentStore, HeartbeatBody, JobUpload } from "./agent-store";

const projectSchema = ConfigResponse.shape.projects.element;

export const getConfig = async (
  store: AgentStore,
  user_id: string,
): Promise<Response> => {
  const { search_config: sc, profile, projects } = await store.config(user_id);
  const body = {
    // Defaults mirror the table defaults, so an agent can run before setup.
    search_config: {
      nuworks_filters: {},
      filter_version: 0,
      posted_within_days: 30,
      coop_cycle: null,
      check_interval_min: 30,
      quiet_hours: null,
      ...Object.fromEntries(
        Object.entries(sc ?? {}).filter(([, v]) => v !== null),
      ),
      exclude_keywords: sc?.exclude_keywords ?? [],
      exclude_companies: sc?.exclude_companies ?? [],
    },
    profile: profile?.profile_json ?? {},
    profile_version: profile?.profile_version ?? 0,
    transcript_added: profile?.transcript_added ?? false,
    // ponytail: rows that do not fit the contract (manual entries have no
    // commit dates) are left out until the contract covers them.
    projects: projects.flatMap((p) => {
      const parsed = projectSchema.safeParse({
        repo_full_name: p.repo_full_name,
        title: p.title,
        ...(p.summary as object | null),
      });
      return parsed.success ? [parsed.data] : [];
    }),
  };
  return Response.json(body);
};

export const uploadJobs = async (
  store: AgentStore,
  user_id: string,
  body: { jobs: JobUpload[]; silent: boolean },
): Promise<Response> => {
  // ponytail: `silent` has no effect yet; push (FR-APR-1) is cut for the demo.
  const created = body.jobs.length
    ? await store.insertNewJobs(user_id, body.jobs)
    : [];
  const made = new Set(created.map((c) => c.nuworks_job_id));
  return Response.json({
    created: created.map((c) => c.application_id),
    duplicates: body.jobs
      .map((j) => j.nuworks_job_id)
      .filter((id) => !made.has(id)),
  });
};

export const recordHeartbeat = async (
  store: AgentStore,
  who: { user_id: string; device_id: string },
  body: HeartbeatBody,
): Promise<Response> => {
  await store.recordHeartbeat(who.user_id, who.device_id, body);
  return Response.json({ ok: true });
};
