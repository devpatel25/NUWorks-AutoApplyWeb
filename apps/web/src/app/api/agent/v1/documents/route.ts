// FR-TLR-6 POST /api/agent/v1/documents: register a generated document after its
// PDF is uploaded to Storage. The contract schema already enforces the
// server-only rules (100 KB, NUL, depth 64, pdf_path matches the body).
import { DocumentRegisterRequest } from "@nuworks/contract";
import { agentData } from "../../../../../lib/agent-data";
import { withDevice } from "../../../../../lib/agent-route";

export const POST = withDevice(
  { body: DocumentRegisterRequest },
  async ({ user_id, body }) => {
    // A01: the path must sit under the token's own {user_id}/ prefix.
    if (body.pdf_path.split("/")[0] !== user_id)
      return Response.json({ error: "forbidden" }, { status: 403 });
    try {
      const result = await agentData.registerDocument(user_id, body);
      if (result === "not_found")
        return Response.json({ error: "not_found" }, { status: 404 });
      if (result === "conflict")
        return Response.json({ error: "conflict" }, { status: 409 });
      return Response.json(result);
    } catch {
      // Generic on purpose: never echo content_json (A09).
      return Response.json({ error: "internal_error" }, { status: 500 });
    }
  },
);
