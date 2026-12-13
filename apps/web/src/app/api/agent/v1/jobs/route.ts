// FR-AGT-3 POST /api/agent/v1/jobs
import { JobsUploadRequest } from "@nuworks/contract";
import { withDevice } from "../../../../../lib/agent-route";
import { uploadJobs } from "../../../../../lib/agent-handlers";
import { agentStore } from "../../../../../lib/agent-store";

export const POST = withDevice(
  { body: JobsUploadRequest },
  ({ user_id, body }) => uploadJobs(agentStore, user_id, body),
);
