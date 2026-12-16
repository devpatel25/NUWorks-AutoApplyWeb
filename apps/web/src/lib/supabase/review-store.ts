// FR-APR-3 the review screen through Supabase as the signed-in student. RLS
// (#25) limits reads and writes to the student's own rows, and the storage
// policy to their own PDFs. The status guard (#31) refuses any move the web may
// not make, including Approve while a document has a pending request.
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ReviewApplicationRow, sameVersions } from "@/lib/review";
import type { ReviewResult, ReviewStore } from "@/lib/review-store";
import { supabaseSettings } from "@/lib/sign-in";

const JOB_COLUMNS =
  "id, title, employer, location, deadline, description, manual_reason, required_docs";
const DOCUMENT_COLUMNS =
  "id, doc_type, version, pdf_path, pending_request, content_json";
const BUCKET = "resumes";
// Signed PDF links last 10 minutes; reloading the page makes new ones.
const LINK_SECONDS = 600;
// The status guard (#31) raises check_violation for a move the web may not make.
const ILLEGAL_TRANSITION = "23514";

export function reviewStore(client: SupabaseClient): ReviewStore {
  async function signedIn(): Promise<boolean> {
    const { data } = await client.auth.getSession();
    return data.session !== null;
  }

  // Only from pending_approval, so a stale page can't move a row that changed.
  async function move(
    applicationId: string,
    to: "approved" | "skipped" | "tailoring",
  ): Promise<ReviewResult> {
    const { data, error } = await client
      .from("applications")
      .update({ status: to })
      .eq("id", applicationId)
      .eq("status", "pending_approval")
      .select("id");
    if (error) {
      return error.code === ILLEGAL_TRANSITION ? "refused" : "error";
    }
    return Array.isArray(data) && data.length === 1 ? "ok" : "refused";
  }

  // FR-TLR-7: mark one document, then send the application back to tailoring
  // so the laptop picks it up. The document policy only allows the first step
  // while the application waits for approval, so it goes first; if the second
  // step fails, the document is put back so Approve isn't stuck. Both steps
  // match the version on screen, so a stale page can't change a newer one. If
  // the undo fails too, the review screen offers Send to laptop again.
  async function requestChange(
    applicationId: string,
    documentId: string,
    version: number,
    patch: Record<string, unknown>,
    undo: Record<string, unknown>,
    request: "redo" | "edit",
  ): Promise<ReviewResult> {
    if (!(await signedIn())) return "error";
    const marked = await client
      .from("tailored_documents")
      .update(patch)
      .eq("id", documentId)
      .eq("application_id", applicationId)
      .eq("pending_request", "none")
      .eq("version", version)
      .select("id");
    if (marked.error || !Array.isArray(marked.data)) return "error";
    if (marked.data.length === 0) return "refused";
    const moved = await move(applicationId, "tailoring");
    if (moved !== "ok") {
      await client
        .from("tailored_documents")
        .update(undo)
        .eq("id", documentId)
        .eq("pending_request", request)
        .eq("version", version)
        .select("id");
    }
    return moved;
  }

  async function signedLinks(
    documents: unknown[],
  ): Promise<Record<string, string>> {
    const idByPath = new Map<string, string>();
    for (const d of documents) {
      if (
        typeof d === "object" &&
        d !== null &&
        "id" in d &&
        "pdf_path" in d &&
        typeof d.id === "string" &&
        typeof d.pdf_path === "string"
      ) {
        idByPath.set(d.pdf_path, d.id);
      }
    }
    if (idByPath.size === 0) return {};
    const { data, error } = await client.storage
      .from(BUCKET)
      .createSignedUrls([...idByPath.keys()], LINK_SECONDS);
    // A failed link only hides that PDF; the page still loads.
    if (error || !Array.isArray(data)) return {};
    const links: Record<string, string> = {};
    for (const s of data) {
      const id = s.path === null ? undefined : idByPath.get(s.path);
      if (id && !s.error && s.signedUrl) links[id] = s.signedUrl;
    }
    return links;
  }

  return {
    async load(applicationId) {
      if (!(await signedIn())) return { kind: "signed-out" };
      const app = await client
        .from("applications")
        .select("id, job_id, status, approved_at")
        .eq("id", applicationId)
        .maybeSingle();
      if (app.error) return { kind: "error" };
      if (app.data === null) return { kind: "not-found" };
      const application = ReviewApplicationRow.safeParse(app.data);
      if (!application.success) return { kind: "error" };

      const job = await client
        .from("jobs")
        .select(JOB_COLUMNS)
        .eq("id", application.data.job_id)
        .maybeSingle();
      if (job.error) return { kind: "error" };
      if (job.data === null) return { kind: "not-found" };

      const docs = await client
        .from("tailored_documents")
        .select(DOCUMENT_COLUMNS)
        .eq("application_id", applicationId);
      if (docs.error || !Array.isArray(docs.data)) return { kind: "error" };
      const documents: unknown[] = docs.data;

      // FR-TLR-9: read the transcript flag only when the posting asks for it.
      let transcriptAdded = false;
      const required: unknown = (job.data as { required_docs?: unknown })
        .required_docs;
      if (Array.isArray(required) && required.includes("transcript")) {
        const { data: auth } = await client.auth.getSession();
        const userId = auth.session?.user.id;
        if (!userId) return { kind: "error" };
        const profile = await client
          .from("profiles")
          .select("transcript_added")
          .eq("user_id", userId)
          .maybeSingle();
        if (profile.error) return { kind: "error" };
        transcriptAdded =
          (profile.data as { transcript_added?: unknown } | null)
            ?.transcript_added === true;
      }

      return {
        kind: "ok",
        application: app.data,
        job: job.data,
        documents,
        pdfUrls: await signedLinks(documents),
        transcriptAdded,
      };
    },

    async approve(applicationId, versions, needsTranscript = false) {
      if (!(await signedIn())) return "error";
      // FR-APR-3: approve only the versions on screen. The database stores the
      // versions it approved, and refuses while a Redo or Edit is pending.
      const current = await client
        .from("tailored_documents")
        .select("doc_type, version, pending_request")
        .eq("application_id", applicationId);
      if (current.error || !Array.isArray(current.data)) return "error";
      if (!sameVersions(versions, current.data)) return "changed";
      // FR-TLR-9: the switch may have been turned off since the page loaded.
      if (needsTranscript) {
        const { data: auth } = await client.auth.getSession();
        const userId = auth.session?.user.id;
        if (!userId) return "error";
        const profile = await client
          .from("profiles")
          .select("transcript_added")
          .eq("user_id", userId)
          .maybeSingle();
        if (profile.error) return "error";
        const added = (profile.data as { transcript_added?: unknown } | null)
          ?.transcript_added;
        if (added !== true) return "refused";
      }
      return move(applicationId, "approved");
    },

    async skip(applicationId) {
      if (!(await signedIn())) return "error";
      return move(applicationId, "skipped");
    },

    requestRedo(applicationId, documentId, version, note) {
      return requestChange(
        applicationId,
        documentId,
        version,
        { pending_request: "redo", redo_note: note },
        { pending_request: "none", redo_note: null },
        "redo",
      );
    },

    requestEdit(applicationId, documentId, version, content, original) {
      return requestChange(
        applicationId,
        documentId,
        version,
        { pending_request: "edit", content_json: content, redo_note: null },
        { pending_request: "none", content_json: original, redo_note: null },
        "edit",
      );
    },

    async resend(applicationId) {
      if (!(await signedIn())) return "error";
      // Only while a request is still waiting; a stale page must not send the
      // whole application back for a fresh tailoring run.
      const docs = await client
        .from("tailored_documents")
        .select("pending_request")
        .eq("application_id", applicationId);
      if (docs.error || !Array.isArray(docs.data)) return "error";
      const waiting = docs.data.some(
        (d: { pending_request?: unknown }) =>
          d.pending_request === "redo" || d.pending_request === "edit",
      );
      if (!waiting) return "refused";
      return move(applicationId, "tailoring");
    },

    async loadProfile() {
      const { data: auth } = await client.auth.getSession();
      const id = auth.session?.user.id;
      if (!id) return null;
      const { data, error } = await client
        .from("profiles")
        .select("profile_json")
        .eq("user_id", id)
        .maybeSingle();
      if (error || data === null) return null;
      return (data as { profile_json?: unknown }).profile_json ?? null;
    },
  };
}

/** The browser's store, or null when Supabase isn't configured. */
export function browserReviewStore(): ReviewStore | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  // Made on first use; in the browser @supabase/ssr returns one shared client.
  let store: ReviewStore | undefined;
  const get = () =>
    (store ??= reviewStore(
      createBrowserClient(settings.url, settings.anonKey),
    ));
  return {
    load: (id) => get().load(id),
    approve: (id, versions, needsTranscript) =>
      get().approve(id, versions, needsTranscript),
    skip: (id) => get().skip(id),
    requestRedo: (id, docId, version, note) =>
      get().requestRedo(id, docId, version, note),
    requestEdit: (id, docId, version, content, original) =>
      get().requestEdit(id, docId, version, content, original),
    resend: (id) => get().resend(id),
    loadProfile: () => get().loadProfile(),
  };
}
