// FR-AGT-3 valid fixtures for every /api/agent/v1 schema. Fictional data only.
const ID = "3f1c2b9a-6d4e-4a8b-9c7d-1e2f3a4b5c6d";
const ID2 = "7a8b9c0d-1e2f-4a3b-8c5d-6e7f8091a2b3";
const AT = "2026-12-06T15:00:00Z";

export const validJob = {
  nuworks_job_id: "0123456789abcdef0123456789abcdef",
  title: "Software Engineering Co-op",
  employer: "Fictional Robotics Inc",
  location: "Boston, MA",
  deadline: "2027-01-15T23:59:00Z",
  postdate: AT,
  description: "Build test tooling for warehouse robots.",
  url: "https://northeastern-csm.symplicity.com/students/app/jobs/detail/0123456789abcdef0123456789abcdef",
  score: 72,
  matched_terms: ["python", "testing"],
  required_docs: ["resume", "cover_letter"],
};

export const validProject = {
  repo_full_name: "demo-student/line-follower",
  title: "Line follower robot",
  description: "PID line follower on an Arduino.",
  readme_excerpt: "A small robot that follows a line.",
  languages: ["C++"],
  topics: ["robotics"],
  first_commit_at: "2025-09-01T12:00:00Z",
  last_commit_at: "2025-11-20T12:00:00Z",
};

export const requestFixtures = {
  PairRequest: { code: "AB12CD34", device_name: "Demo laptop" },
  FiltersUploadRequest: { definitions: { majors: [] }, fetched_at: AT },
  ProjectsUploadRequest: { projects: [validProject] },
  JobsUploadRequest: { jobs: [validJob], silent: false },
  DocumentRegisterRequest: {
    application_id: ID,
    doc_type: "resume",
    content_json: { sections: [] },
    pdf_path: `${ID2}/${ID}/resume.pdf`,
    version: 1,
    profile_version: 3,
  },
  StatusUpdateRequest: { status: "pending_approval" },
  UploadsRecordRequest: {
    uploads: [
      {
        nuworks_document_id: "doc-123",
        application_id: ID,
        is_transcript: false,
      },
    ],
    deleted_ids: [],
  },
  HeartbeatRequest: {
    last_scrape_at: AT,
    version: "0.1.0",
    nuworks_session: "ok",
  },
} as const;

export const responseFixtures = {
  PairResponse: {
    device_id: ID,
    token: "t".repeat(43),
    supabase_url: "https://abc.supabase.co",
    supabase_anon_key: "anon-public-key",
  },
  SessionResponse: { access_token: "jwt-placeholder", expires_at: AT },
  ConfigResponse: {
    search_config: {
      nuworks_filters: {},
      filter_version: 1,
      posted_within_days: 30,
      exclude_keywords: ["senior"],
      exclude_companies: [],
      coop_cycle: "Summer/Fall 2027",
      check_interval_min: 30,
      quiet_hours: { start: "22:00", end: "07:00" },
    },
    profile: { contact: { name: "Demo Student" } },
    profile_version: 3,
    projects: [validProject],
    transcript_added: true,
  },
  JobsUploadResponse: { created: [ID], duplicates: [] },
  WorkResponse: {
    login_requested_at: null,
    applications: [
      {
        id: ID,
        job_id: ID2,
        nuworks_job_id: validJob.nuworks_job_id,
        status: "tailoring",
        updated_at: AT,
        approved_versions: null,
        documents: [
          {
            id: ID2,
            doc_type: "resume",
            version: 2,
            pending_request: "redo",
            redo_note: "Lead with the robotics project",
          },
        ],
      },
    ],
  },
  DocumentRegisterResponse: { document_id: ID },
  OkResponse: { ok: true },
} as const;
