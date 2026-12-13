// FR-APR-5 POST /api/agent/v1/applications/{id}/status: the agent's status moves.
// The DB trigger (agent_set_status) decides legality; illegal moves are 409.
import { StatusUpdateRequest, WorkResponse } from "@nuworks/contract";
import { agentData } from "../../../../../../../lib/agent-data";
import { withDevice } from "../../../../../../../lib/agent-route";

// The contract's uuid rule for application ids (web has no direct zod dep).
const ApplicationId = WorkResponse.shape.applications.element.shape.id;

type Body = ReturnType<typeof StatusUpdateRequest.parse>;
type Ctx = { params: Promise<{ id: string }> };

export const POST = withDevice<Body, Ctx>(
  { body: StatusUpdateRequest },
  async ({ user_id, body, ctx }) => {
    const { id } = await ctx.params;
    if (!ApplicationId.safeParse(id).success)
      return Response.json(
        { error: "invalid_request", field_errors: { id: "Invalid UUID" } },
        { status: 400 },
      );
    try {
      const result = await agentData.setApplicationStatus(
        user_id,
        id,
        body.status,
        body.failure_reason ?? null,
      );
      if (result === "not_found")
        return Response.json({ error: "not_found" }, { status: 404 });
      if (result === "illegal")
        return Response.json({ error: "illegal_transition" }, { status: 409 });
      return Response.json({ ok: true });
    } catch {
      // Generic on purpose: never echo failure_reason (A09).
      return Response.json({ error: "internal_error" }, { status: 500 });
    }
  },
);
