// FR-APR-4 / FR-APR-5 / FR-TLR-6 server-only data layer for the D5 agent routes.
// Service role over PostgREST (CLAUDE.md: server code only). Every query is
// scoped by the user_id the device token mapped to, never one from the request.
// ponytail: same plain-fetch approach as device-store.ts; fold both into one
// helper (or supabase-js) once D1 (#44) is on main.
import type {
  ApplicationStatus,
  DocumentRegisterRequest,
  UploadsRecordRequest,
} from "@nuworks/contract";

export type DocumentInput = ReturnType<typeof DocumentRegisterRequest.parse>;
export type UploadsInput = ReturnType<typeof UploadsRecordRequest.parse>;

export type WorkRow = {
  id: string;
  job_id: string;
  nuworks_job_id: string;
  status: string;
  updated_at: string;
  approved_versions: Record<string, number> | null;
  documents: {
    id: string;
    doc_type: string;
    version: number;
    pending_request: string;
    redo_note: string | null;
    content_json: unknown;
  }[];
};

type DbWorkRow = Omit<WorkRow, "nuworks_job_id" | "documents"> & {
  jobs: { nuworks_job_id: string };
  tailored_documents: WorkRow["documents"];
};

const send = (path: string, init: RequestInit = {}): Promise<Response> => {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("supabase env missing");
  return fetch(`${url}/rest/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
      ...init.headers,
    },
  });
};

// Status only: the URL holds user ids and the body may echo student data (A09).
const failed = (res: Response) =>
  new Error(`agent data query failed: ${res.status}`);

const rows = async <T>(path: string, init?: RequestInit): Promise<T[]> => {
  const res = await send(path, init);
  if (!res.ok) throw failed(res);
  return (await res.json()) as T[];
};

// For return=minimal writes: no JSON body to parse.
const write = async (path: string, init: RequestInit): Promise<void> => {
  const res = await send(path, init);
  if (!res.ok) throw failed(res);
};

const enc = encodeURIComponent;

/** The application's status, or null when it is not this student's (same answer for unknown). */
const applicationStatus = async (
  user_id: string,
  application_id: string,
): Promise<string | null> =>
  (
    await rows<{ status: string }>(
      `applications?select=id,status&limit=1&id=eq.${enc(application_id)}&user_id=eq.${enc(user_id)}`,
    )
  )[0]?.status ?? null;

export const agentData = {
  /**
   * FR-AGT-5: record uploaded and deleted NUworks document ids. Repeats are no-ops:
   * unique (user_id, nuworks_document_id) + ignore-duplicates. Ownership of
   * application_id is checked first, so nothing is written on a foreign id.
   */
  async recordUploads(
    user_id: string,
    { uploads, deleted_ids }: UploadsInput,
  ): Promise<"ok" | "not_found"> {
    const apps = new Set(uploads.flatMap((u) => u.application_id ?? []));
    for (const id of apps)
      if ((await applicationStatus(user_id, id)) === null) return "not_found";
    if (uploads.length > 0) {
      await write("agent_uploads?on_conflict=user_id,nuworks_document_id", {
        method: "POST",
        headers: { prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify(
          uploads.map((u) => ({
            user_id,
            nuworks_document_id: u.nuworks_document_id,
            application_id: u.application_id ?? null,
            is_transcript: u.is_transcript,
          })),
        ),
      });
    }
    if (deleted_ids.length > 0) {
      // Own live rows only; other students' ids match nothing.
      const list = deleted_ids
        .map((d) => `"${d.replace(/(["\\])/g, "\\$1")}"`)
        .join(",");
      await write(
        `agent_uploads?user_id=eq.${enc(user_id)}&deleted_at=is.null&nuworks_document_id=in.(${enc(list)})`,
        {
          method: "PATCH",
          headers: { prefer: "return=minimal" },
          body: JSON.stringify({ deleted_at: new Date().toISOString() }),
        },
      );
    }
    return "ok";
  },

  /** FR-APR-4: the student's applications in tailoring or approved, with their documents. */
  // `since` is accepted for the contract but not applied: applications.updated_at is not bumped
  // on status moves, so filtering on it would hide applications that just entered
  // tailoring/approved. The set is small, so the agent gets all of them and de-duplicates.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- accepted, deliberately not applied
  async listWork(user_id: string, _since: string | null): Promise<WorkRow[]> {
    const select =
      "id,job_id,status,updated_at,approved_versions,jobs!inner(nuworks_job_id)," +
      "tailored_documents(id,doc_type,version,pending_request,redo_note,content_json)";
    const filter = `user_id=eq.${enc(user_id)}&status=in.(tailoring,approved)`;
    const data = await rows<DbWorkRow>(
      `applications?select=${select}&${filter}&order=updated_at.asc`,
    );
    return data.map(({ jobs, tailored_documents, ...app }) => ({
      ...app,
      nuworks_job_id: jobs.nuworks_job_id,
      documents: tailored_documents,
    }));
  },

  /** FR-TLR-6: upsert the one row per (application, doc_type); a fresh version clears Redo/Edit. */
  async registerDocument(
    user_id: string,
    doc: DocumentInput,
  ): Promise<{ document_id: string } | "not_found" | "conflict"> {
    const status = await applicationStatus(user_id, doc.application_id);
    if (status === null) return "not_found";
    // Documents are only (re)generated while tailoring (Tailor, Redo and Edit all return there).
    // Anything later would rewrite what the student approved or what was submitted.
    if (status !== "tailoring") return "conflict";
    const [row] = await rows<{ id: string }>(
      "tailored_documents?on_conflict=application_id,doc_type&select=id",
      {
        method: "POST",
        headers: {
          prefer: "resolution=merge-duplicates,return=representation",
        },
        body: JSON.stringify({
          user_id,
          ...doc,
          pending_request: "none",
          redo_note: null,
          updated_at: new Date().toISOString(),
        }),
      },
    );
    if (!row) throw new Error("agent data query failed: no row");
    return { document_id: row.id };
  },

  /** FR-APR-5: agent move through agent_set_status; the DB trigger decides legality. */
  async setApplicationStatus(
    user_id: string,
    application_id: string,
    to: ApplicationStatus,
    reason: string | null,
  ): Promise<"ok" | "illegal" | "not_found"> {
    // agent_set_status updates 0 rows silently for an unknown id, so check first.
    if ((await applicationStatus(user_id, application_id)) === null)
      return "not_found";
    const res = await send("rpc/agent_set_status", {
      method: "POST",
      body: JSON.stringify({
        p_user_id: user_id,
        p_application_id: application_id,
        p_to: to,
        p_reason: reason,
      }),
    });
    if (res.ok) return "ok";
    const err = (await res.json().catch(() => null)) as {
      code?: string;
    } | null;
    if (err?.code === "23514") return "illegal";
    throw failed(res);
  },
};
