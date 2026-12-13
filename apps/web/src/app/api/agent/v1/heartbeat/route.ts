// FR-AGT-6 POST /api/agent/v1/heartbeat
import { HeartbeatRequest } from "@nuworks/contract";
import { withDevice } from "../../../../../lib/agent-route";
import { recordHeartbeat } from "../../../../../lib/agent-handlers";
import { agentStore } from "../../../../../lib/agent-store";

export const POST = withDevice(
  { body: HeartbeatRequest },
  ({ user_id, device_id, body }) =>
    recordHeartbeat(agentStore, { user_id, device_id }, body),
);
