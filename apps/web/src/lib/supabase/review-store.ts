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
const DOCUMENT_COLUMNS = "id, doc_type, version, pdf_path, pending_request";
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
    to: "approved" | "skipped",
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

      return {
        kind: "ok",
        application: app.data,
        job: job.data,
        documents,
        pdfUrls: await signedLinks(documents),
      };
    },

    async approve(applicationId, versions) {
      if (!(await signedIn())) return "error";
      // FR-APR-3: approve only the versions on screen. The database stores the
      // versions it approved, and refuses while a Redo or Edit is pending.
      const current = await client
        .from("tailored_documents")
        .select("doc_type, version, pending_request")
        .eq("application_id", applicationId);
      if (current.error || !Array.isArray(current.data)) return "error";
      if (!sameVersions(versions, current.data)) return "changed";
      return move(applicationId, "approved");
    },

    async skip(applicationId) {
      if (!(await signedIn())) return "error";
      return move(applicationId, "skipped");
    },

    async requestRedo(applicationId, documentId, note) {
      void applicationId;
      void documentId;
      void note;
      return "error";
    },

    async requestEdit(applicationId, documentId, content, original) {
      void applicationId;
      void documentId;
      void content;
      void original;
      return "error";
    },

    async loadProfile() {
      return null;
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
    approve: (id, versions) => get().approve(id, versions),
    skip: (id) => get().skip(id),
    requestRedo: (id, docId, note) => get().requestRedo(id, docId, note),
    requestEdit: (id, docId, content, original) =>
      get().requestEdit(id, docId, content, original),
    loadProfile: () => get().loadProfile(),
  };
}
