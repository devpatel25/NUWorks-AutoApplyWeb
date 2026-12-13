// FR-AGT-4 GET /api/agent/v1/config
import { withDevice } from "../../../../../lib/agent-route";
import { getConfig } from "../../../../../lib/agent-handlers";
import { agentStore } from "../../../../../lib/agent-store";

export const GET = withDevice({}, ({ user_id }) =>
  getConfig(agentStore, user_id),
);
