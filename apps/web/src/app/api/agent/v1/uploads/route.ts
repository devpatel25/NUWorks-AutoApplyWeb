// FR-AGT-5 POST /api/agent/v1/uploads: record NUworks documents the agent uploaded or deleted.
import { UploadsRecordRequest } from "@nuworks/contract";
import { agentData } from "../../../../../lib/agent-data";
import { withDevice } from "../../../../../lib/agent-route";

export const POST = withDevice(
  { body: UploadsRecordRequest },
  async ({ user_id, body }) => {
    try {
      const result = await agentData.recordUploads(user_id, body);
      if (result === "not_found")
        return Response.json({ error: "not_found" }, { status: 404 });
      return Response.json({ ok: true });
    } catch {
      return Response.json({ error: "internal_error" }, { status: 500 });
    }
  },
);
