// FR-APR-4 / FR-APR-3 GET /api/agent/v1/work?since=: polling fallback for the agent.
// user_id comes only from the device token (withDevice); a query user_id is ignored.
import { WorkResponse } from "@nuworks/contract";
import { agentData, type WorkRow } from "../../../../../lib/agent-data";
import { withDevice } from "../../../../../lib/agent-route";
import { agentStore } from "../../../../../lib/agent-store";

// Reuse the contract's own datetime rule for `since` (web has no direct zod dep).
const Since = WorkResponse.shape.applications.element.shape.updated_at;

// The transcript is never a generated document: keep it out of both lists (FR-TLR-9).
const toWork = ({ approved_versions, documents, ...app }: WorkRow) => ({
  id: app.id,
  job_id: app.job_id,
  nuworks_job_id: app.nuworks_job_id,
  status: app.status,
  updated_at: app.updated_at,
  approved_versions: approved_versions
    ? Object.fromEntries(
        Object.entries(approved_versions).filter(([k]) => k !== "transcript"),
      )
    : null,
  documents: documents
    .filter((d) => d.doc_type !== "transcript")
    .map((d) => ({
      id: d.id,
      doc_type: d.doc_type,
      version: d.version,
      pending_request: d.pending_request,
      redo_note: d.redo_note,
      content_json: d.content_json,
    })),
});

export const GET = withDevice({}, async ({ user_id, req }) => {
  const raw = new URL(req.url).searchParams.get("since");
  const since = raw === null ? null : Since.safeParse(raw);
  if (since && !since.success)
    return Response.json(
      { error: "invalid_request", field_errors: { since: "Invalid datetime" } },
      { status: 400 },
    );
  try {
    const [rows, login_requested_at] = await Promise.all([
      agentData.listWork(user_id, since ? since.data : null),
      agentStore.loginRequestedAt(user_id), // FR-AGT-2
    ]);
    return Response.json({
      applications: rows.map(toWork),
      login_requested_at,
    });
  } catch {
    // Generic on purpose: the error may carry student data (A09).
    return Response.json({ error: "internal_error" }, { status: 500 });
  }
});
