// FR-AGT-3 agent v1 contract schemas (plan Task 3, issue #3).
import { describe, expect, test } from "vitest";
import * as contract from "../src/agent-v1";
import {
  requestFixtures,
  responseFixtures,
  validJob,
  validProject,
} from "./fixtures";

const fixtures = { ...requestFixtures, ...responseFixtures };
type Name = keyof typeof fixtures;
const names = Object.keys(fixtures) as Name[];

describe("AC-1 every named schema exists and accepts a valid fixture", () => {
  test.each(names)("FR-AGT-3 %s parses its valid fixture", (name) => {
    const schema = contract[name];
    expect(schema.safeParse(fixtures[name]).success).toBe(true);
  });

  test("FR-AGT-3 DocType has the four doc types", () =>
    expect(contract.DocType.options).toEqual([
      "resume",
      "cover_letter",
      "work_sample",
      "transcript",
    ]));

  test("FR-AGT-3 NuworksSessionState is ok | expired", () =>
    expect(contract.NuworksSessionState.options).toEqual(["ok", "expired"]));
});

describe("AC-2 request schemas are strict and never accept user_id", () => {
  const requestNames = Object.keys(
    requestFixtures,
  ) as (keyof typeof requestFixtures)[];

  test.each(requestNames)("FR-AGT-3 %s rejects user_id", (name) =>
    expect(
      contract[name].safeParse({ ...requestFixtures[name], user_id: "u1" })
        .success,
    ).toBe(false),
  );

  test.each(requestNames)("FR-AGT-3 %s rejects an unknown key", (name) =>
    expect(
      contract[name].safeParse({ ...requestFixtures[name], extra: 1 }).success,
    ).toBe(false),
  );

  test("FR-AGT-3 nested job objects reject unknown keys", () =>
    expect(
      contract.JobsUploadRequest.safeParse({
        jobs: [{ ...validJob, user_id: "u1" }],
        silent: false,
      }).success,
    ).toBe(false));
});

describe("AC-3 JobsUploadRequest field rules", () => {
  const withJob = (patch: Record<string, unknown>) =>
    contract.JobsUploadRequest.safeParse({
      jobs: [{ ...validJob, ...patch }],
      silent: false,
    }).success;

  test("FR-AGT-3 rejects a non-hex job id", () =>
    expect(withJob({ nuworks_job_id: "xyz" })).toBe(false));
  test("FR-AGT-3 rejects a 31-char hex job id", () =>
    expect(withJob({ nuworks_job_id: "a".repeat(31) })).toBe(false));
  test("FR-AGT-3 rejects score 101", () =>
    expect(withJob({ score: 101 })).toBe(false));
  test("FR-AGT-3 rejects score -1", () =>
    expect(withJob({ score: -1 })).toBe(false));
  test("FR-AGT-3 rejects a fractional score", () =>
    expect(withJob({ score: 2.5 })).toBe(false));
  test("FR-AGT-3 rejects an unknown required doc type", () =>
    expect(withJob({ required_docs: ["cv"] })).toBe(false));
  test("FR-AGT-3 accepts score bounds 0 and 100", () => {
    expect(withJob({ score: 0 })).toBe(true);
    expect(withJob({ score: 100 })).toBe(true);
  });
});

describe("AC-4 StatusUpdateRequest allows only agent targets", () => {
  const parse = (body: Record<string, unknown>) =>
    contract.StatusUpdateRequest.safeParse(body).success;

  test.each(["pending_approval", "submitting", "submitted"])(
    "FR-AGT-3 accepts agent target %s",
    (status) => expect(parse({ status })).toBe(true),
  );
  test("FR-AGT-3 accepts failed with a reason", () =>
    expect(parse({ status: "failed", failure_reason: "Session expired" })).toBe(
      true,
    ));
  test.each(["approved", "tailoring", "skipped", "expired", "new_match"])(
    "FR-AGT-3 rejects non-agent target %s",
    (status) => expect(parse({ status })).toBe(false),
  );
  test("FR-AGT-3 rejects failed without a reason", () =>
    expect(parse({ status: "failed" })).toBe(false));
  test("FR-AGT-3 rejects failed with an empty reason", () =>
    expect(parse({ status: "failed", failure_reason: "" })).toBe(false));
  test("FR-AGT-3 rejects a reason on a non-failed status", () =>
    expect(parse({ status: "submitted", failure_reason: "x" })).toBe(false));
});

describe("AC-5 document type and README limits", () => {
  test("FR-AGT-3 DocumentRegisterRequest rejects doc_type transcript", () =>
    expect(
      contract.DocumentRegisterRequest.safeParse({
        ...requestFixtures.DocumentRegisterRequest,
        doc_type: "transcript",
      }).success,
    ).toBe(false));

  const withReadme = (readme_excerpt: string) =>
    contract.ProjectsUploadRequest.safeParse({
      projects: [{ ...validProject, readme_excerpt }],
    }).success;

  test("FR-AGT-3 ProjectsUploadRequest rejects a README over 8000 chars", () =>
    expect(withReadme("a".repeat(8001))).toBe(false));
  test("FR-AGT-3 ProjectsUploadRequest accepts exactly 8000 chars", () =>
    expect(withReadme("a".repeat(8000))).toBe(true));
});

describe("review: job url must be https (untrusted job data, A03)", () => {
  const withUrl = (url: string) =>
    contract.JobsUploadRequest.safeParse({
      jobs: [{ ...validJob, url }],
      silent: false,
    }).success;

  test("FR-AGT-3 rejects a javascript: url", () =>
    expect(withUrl("javascript:alert(1)")).toBe(false));
  test("FR-AGT-3 rejects a plain http url", () =>
    expect(withUrl("http://nuworks.example.test/jobs/1")).toBe(false));
});

describe("D2: job url is https on the NUworks host only (A03, A10)", () => {
  const withUrl = (url: string) =>
    contract.JobsUploadRequest.safeParse({
      jobs: [{ ...validJob, url }],
      silent: false,
    }).success;
  const HOST = "https://northeastern-csm.symplicity.com";

  test.each([
    "https://nuworks.example.test/jobs/1",
    "https://x@evil.example/",
    `${HOST}@evil.example/`,
    `https://user:pw@northeastern-csm.symplicity.com/`,
    `${HOST}:99999/jobs`,
    `${HOST}:443/jobs`,
    `${HOST}.evil.example/`,
    "http://northeastern-csm.symplicity.com/jobs",
    `${HOST}/jobs/a b`,
    HOST, // the DB check needs a slash after the host: no path, no job
    `${HOST}?x=1`,
    `${HOST}#frag`,
  ])("FR-AGT-3 rejects %s", (url) => expect(withUrl(url)).toBe(false));

  test.each([
    `${HOST}/`,
    `${HOST}/students/app/jobs/detail/0123456789abcdef0123456789abcdef`,
    `${HOST}/students/?mode=list&id=1#top`,
  ])("FR-AGT-3 accepts %s", (url) => expect(withUrl(url)).toBe(true));
});

describe("D2: job text fields are plain text, no HTML tags (A03)", () => {
  const withJob = (patch: Record<string, unknown>) =>
    contract.JobsUploadRequest.safeParse({
      jobs: [{ ...validJob, ...patch }],
      silent: false,
    }).success;

  test.each([
    ["title", "<b>Co-op</b>"],
    ["employer", "<img src=x onerror=alert(1)>"],
    ["location", "Boston</td>"],
    ["description", "Intro <!-- hidden --> text"],
    ["description", "Line one<br/>line two"],
  ])("FR-AGT-3 rejects a tag in %s: %s", (field, value) =>
    expect(withJob({ [field]: value })).toBe(false),
  );

  test.each([
    ["title", "List<T> engineer"],
    ["employer", "Acme<K,V> Labs"],
    ["location", "a<b"],
    ["description", "Uses List<T> and Map<K,V>"],
    ["description", "when x<y or C<5 then x <= y"],
  ])("FR-AGT-3 accepts non-HTML < in %s: %s", (field, value) =>
    expect(withJob({ [field]: value })).toBe(true),
  );

  test.each([
    ["description", "Intro <script>alert(1)</script>"],
    ["description", "<SCRIPT>alert(1)</SCRIPT>"],
    ["title", "<B>Co-op</B>"],
    ["description", "<b>bold</b>"],
    ["location", "Boston</td>"],
    ["description", "x <img src=x onerror=alert(1)>"],
    ["description", "x <IMG src=x>"],
    ["description", "line<br/>two"],
    ["description", "line<br>two"],
    ["description", "<?xml version='1.0'?>"],
    ["description", "<!DOCTYPE html>"],
  ])("FR-AGT-3 still rejects known tag in %s: %s", (field, value) =>
    expect(withJob({ [field]: value })).toBe(false),
  );

  // Opening tag only, no "</" or "<!" elsewhere, so the tag-name check alone
  // must reject it.
  test.each([
    ["description", "Intro <script>alert(1)"],
    ["description", "<SCRIPT src=x>"],
    ["title", "<b>Co-op"],
    ["title", "<B>Co-op"],
    ["description", "<details open>more"],
    ["description", "<source src=x>"],
    ["description", "long<wbr>word"],
    ["description", "<s>old price"],
    ["description", "<svg onload=alert(1)>"],
  ])("FR-AGT-3 rejects an opening-only tag in %s: %s", (field, value) =>
    expect(withJob({ [field]: value })).toBe(false),
  );

  test.each(["Pay < $30/hr", "We <3 robots", "x <= y and y > z"])(
    "FR-AGT-3 accepts a bare < in the description: %s",
    (description) => expect(withJob({ description })).toBe(true),
  );
});

describe("D1: pdf_path is {user_id}/{application_id}/{doc_type}.pdf (A01)", () => {
  const body = requestFixtures.DocumentRegisterRequest;
  const withPath = (pdf_path: string) =>
    contract.DocumentRegisterRequest.safeParse({ ...body, pdf_path }).success;
  const userId = body.pdf_path.split("/")[0];

  test("FR-AGT-3 rejects the old {user_id}/{document_id}.pdf shape", () =>
    expect(withPath(`${userId}/${body.application_id}.pdf`)).toBe(false));
  test("FR-AGT-3 rejects a path for another application", () =>
    expect(withPath(`${userId}/${userId}/resume.pdf`)).toBe(false));
  test("FR-AGT-3 rejects a path for another doc type", () =>
    expect(withPath(`${userId}/${body.application_id}/cover_letter.pdf`)).toBe(
      false,
    ));
  test("FR-AGT-3 rejects a transcript path", () =>
    expect(
      contract.DocumentRegisterRequest.safeParse({
        ...body,
        doc_type: "transcript",
        pdf_path: `${userId}/${body.application_id}/transcript.pdf`,
      }).success,
    ).toBe(false));
  test("FR-AGT-3 accepts a matching cover letter path", () =>
    expect(
      contract.DocumentRegisterRequest.safeParse({
        ...body,
        doc_type: "cover_letter",
        pdf_path: `${userId}/${body.application_id}/cover_letter.pdf`,
      }).success,
    ).toBe(true));

  test("FR-AGT-3 rejects a traversal path", () =>
    expect(withPath("../other/doc.pdf")).toBe(false));
  test("FR-AGT-3 rejects a nested path", () =>
    expect(
      withPath(`${requestFixtures.DocumentRegisterRequest.pdf_path}/x.pdf`),
    ).toBe(false));
  test("FR-AGT-3 rejects a non-pdf file", () =>
    expect(
      withPath(
        requestFixtures.DocumentRegisterRequest.pdf_path.replace(
          ".pdf",
          ".html",
        ),
      ),
    ).toBe(false));
});

describe("review: optional fields accept null (Python None, Postgres NULL)", () => {
  test("FR-AGT-3 JobsUploadRequest accepts null deadline and manual_reason", () =>
    expect(
      contract.JobsUploadRequest.safeParse({
        jobs: [{ ...validJob, deadline: null, manual_reason: null }],
        silent: false,
      }).success,
    ).toBe(true));

  test("FR-AGT-3 UploadsRecordRequest accepts a null application_id", () =>
    expect(
      contract.UploadsRecordRequest.safeParse({
        uploads: [
          {
            nuworks_document_id: "doc-1",
            application_id: null,
            is_transcript: true,
          },
        ],
        deleted_ids: [],
      }).success,
    ).toBe(true));

  test("FR-AGT-3 WorkResponse accepts null redo_note and content_json", () => {
    const [app] = responseFixtures.WorkResponse.applications;
    const [doc] = app.documents;
    expect(
      contract.WorkResponse.safeParse({
        login_requested_at: null,
        applications: [
          {
            ...app,
            documents: [{ ...doc, redo_note: null, content_json: null }],
          },
        ],
      }).success,
    ).toBe(true);
  });
});

describe("review: request sizes are bounded (500 MB free-tier DB)", () => {
  const ok = (name: keyof typeof requestFixtures, body: unknown) =>
    contract[name].safeParse(body).success;

  test("FR-AGT-3 JobsUploadRequest takes at most 5 jobs per batch", () => {
    expect(
      ok("JobsUploadRequest", { jobs: Array(5).fill(validJob), silent: true }),
    ).toBe(true);
    expect(
      ok("JobsUploadRequest", { jobs: Array(6).fill(validJob), silent: true }),
    ).toBe(false);
  });
  test("FR-AGT-3 a worst-case max batch stays under Vercel's 4.5 MB body limit", () => {
    // The agent is Python: json.dumps (ensure_ascii=True, also what requests
    // sends) writes every non-ASCII UTF-16 unit as a 6-byte \uXXXX escape, so
    // one emoji (a surrogate pair, one code point) costs 12 bytes, the most
    // any character can.
    const pythonJson = (v: unknown) =>
      JSON.stringify(v).replace(
        /[\u0080-\uffff]/g,
        (u) => `\\u${u.charCodeAt(0).toString(16).padStart(4, "0")}`,
      );
    const c = (n: number) => "\u{1F600}".repeat(n);
    const host = "https://northeastern-csm.symplicity.com/";
    const job = {
      ...validJob,
      title: c(500),
      employer: c(500),
      location: c(500),
      description: c(50000),
      url: host + "a".repeat(2048 - host.length),
      matched_terms: Array(100).fill(c(100)),
      manual_reason: c(500),
    };
    const batch = { jobs: Array(5).fill(job), silent: false };
    expect(ok("JobsUploadRequest", batch)).toBe(true);
    expect(pythonJson(batch).length).toBeLessThan(4_500_000);
  });
  test("FR-AGT-3 content_json is at most 100 KB serialized", () => {
    const withContent = (content_json: unknown) =>
      ok("DocumentRegisterRequest", {
        ...requestFixtures.DocumentRegisterRequest,
        content_json,
      });
    expect(withContent({ text: "a".repeat(99_000) })).toBe(true);
    expect(withContent({ text: "a".repeat(100_001) })).toBe(false);
    // Bytes, not characters: 40,000 three-byte characters is 120 KB.
    expect(withContent({ text: "\u20ac".repeat(40_000) })).toBe(false);
  });
  test("FR-AGT-3 job description is at most 50000 chars", () =>
    expect(
      ok("JobsUploadRequest", {
        jobs: [{ ...validJob, description: "a".repeat(50001) }],
        silent: false,
      }),
    ).toBe(false));
  test("FR-AGT-3 job title is at most 500 chars", () =>
    expect(
      ok("JobsUploadRequest", {
        jobs: [{ ...validJob, title: "a".repeat(501) }],
        silent: false,
      }),
    ).toBe(false));
  test("FR-AGT-3 ProjectsUploadRequest takes at most 100 projects", () =>
    expect(
      ok("ProjectsUploadRequest", { projects: Array(101).fill(validProject) }),
    ).toBe(false));
  test("FR-AGT-3 UploadsRecordRequest takes at most 100 deleted ids", () =>
    expect(
      ok("UploadsRecordRequest", {
        uploads: [],
        deleted_ids: Array(101).fill("doc-1"),
      }),
    ).toBe(false));
  test("FR-AGT-3 failure_reason is at most 1000 chars", () =>
    expect(
      ok("StatusUpdateRequest", {
        status: "failed",
        failure_reason: "a".repeat(1001),
      }),
    ).toBe(false));
});

describe("D3: requests are strict, responses are forward-compatible", () => {
  const responseNames = Object.keys(
    responseFixtures,
  ) as (keyof typeof responseFixtures)[];

  test.each(responseNames)("FR-AGT-3 %s accepts an unknown key", (name) =>
    expect(
      contract[name].safeParse({ ...responseFixtures[name], extra: 1 }).success,
    ).toBe(true),
  );

  test("FR-AGT-3 nested response objects accept unknown keys", () => {
    const config = responseFixtures.ConfigResponse;
    expect(
      contract.ConfigResponse.safeParse({
        ...config,
        search_config: {
          ...config.search_config,
          extra: 1,
          quiet_hours: { ...config.search_config.quiet_hours, tz: "UTC" },
        },
        projects: [{ ...validProject, stars: 3 }],
      }).success,
    ).toBe(true);
    const [app] = responseFixtures.WorkResponse.applications;
    expect(
      contract.WorkResponse.safeParse({
        login_requested_at: null,
        applications: [
          { ...app, extra: 1, documents: [{ ...app.documents[0], extra: 1 }] },
        ],
      }).success,
    ).toBe(true);
  });
});

describe("review: field rules", () => {
  const config = responseFixtures.ConfigResponse;
  const withQuietHours = (start: string) =>
    contract.ConfigResponse.safeParse({
      ...config,
      search_config: {
        ...config.search_config,
        quiet_hours: { start, end: "07:00" },
      },
    }).success;

  test.each(["99:99", "24:00", "12:60", "7:00"])(
    "FR-AGT-3 quiet_hours rejects %s",
    (time) => expect(withQuietHours(time)).toBe(false),
  );
  test.each(["00:00", "23:59"])("FR-AGT-3 quiet_hours accepts %s", (time) =>
    expect(withQuietHours(time)).toBe(true),
  );

  test("FR-AGT-3 WorkResponse rejects a transcript document", () => {
    const [app] = responseFixtures.WorkResponse.applications;
    expect(
      contract.WorkResponse.safeParse({
        login_requested_at: null,
        applications: [
          {
            ...app,
            documents: [{ ...app.documents[0], doc_type: "transcript" }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  test("FR-AGT-3 StatusUpdateRequest accepts a null reason on a non-failed status", () =>
    expect(
      contract.StatusUpdateRequest.safeParse({
        status: "submitted",
        failure_reason: null,
      }).success,
    ).toBe(true));
  test("FR-AGT-3 StatusUpdateRequest rejects a null reason when failed", () =>
    expect(
      contract.StatusUpdateRequest.safeParse({
        status: "failed",
        failure_reason: null,
      }).success,
    ).toBe(false));

  test.each(["", "   ", "\t\n", "　"])(
    "FR-AGT-3 rejects a blank job or project title %j",
    (title) => {
      expect(
        contract.JobsUploadRequest.safeParse({
          jobs: [{ ...validJob, title }],
          silent: false,
        }).success,
      ).toBe(false);
      expect(
        contract.ProjectsUploadRequest.safeParse({
          projects: [{ ...validProject, title }],
        }).success,
      ).toBe(false);
    },
  );

  test("FR-AGT-3 required_docs rejects duplicates", () =>
    expect(
      contract.JobsUploadRequest.safeParse({
        jobs: [{ ...validJob, required_docs: ["resume", "resume"] }],
        silent: false,
      }).success,
    ).toBe(false));
});

describe("review: free text rejects NUL (Postgres text and jsonb cannot store it)", () => {
  const NUL = "a\u0000b";
  const body = requestFixtures;
  test.each<[string, keyof typeof requestFixtures, unknown]>([
    [
      "job title",
      "JobsUploadRequest",
      { jobs: [{ ...validJob, title: NUL }], silent: false },
    ],
    [
      "job description",
      "JobsUploadRequest",
      { jobs: [{ ...validJob, description: NUL }], silent: false },
    ],
    [
      "job manual_reason",
      "JobsUploadRequest",
      { jobs: [{ ...validJob, manual_reason: NUL }], silent: false },
    ],
    [
      "matched term",
      "JobsUploadRequest",
      { jobs: [{ ...validJob, matched_terms: [NUL] }], silent: false },
    ],
    [
      "project readme",
      "ProjectsUploadRequest",
      { projects: [{ ...validProject, readme_excerpt: NUL }] },
    ],
    [
      "project repo name",
      "ProjectsUploadRequest",
      { projects: [{ ...validProject, repo_full_name: NUL }] },
    ],
    [
      "project language",
      "ProjectsUploadRequest",
      { projects: [{ ...validProject, languages: [NUL] }] },
    ],
    ["device name", "PairRequest", { ...body.PairRequest, device_name: NUL }],
    [
      "failure_reason",
      "StatusUpdateRequest",
      { status: "failed", failure_reason: NUL },
    ],
    [
      "agent version",
      "HeartbeatRequest",
      { ...body.HeartbeatRequest, version: NUL },
    ],
    [
      "NUworks document id",
      "UploadsRecordRequest",
      {
        uploads: [{ nuworks_document_id: NUL, is_transcript: false }],
        deleted_ids: [],
      },
    ],
    ["deleted id", "UploadsRecordRequest", { uploads: [], deleted_ids: [NUL] }],
    [
      "content_json value",
      "DocumentRegisterRequest",
      { ...body.DocumentRegisterRequest, content_json: { a: [{ b: NUL }] } },
    ],
    [
      "content_json key",
      "DocumentRegisterRequest",
      { ...body.DocumentRegisterRequest, content_json: { [NUL]: 1 } },
    ],
    [
      "filter definitions",
      "FiltersUploadRequest",
      { ...body.FiltersUploadRequest, definitions: { majors: [NUL] } },
    ],
  ])("FR-AGT-3 rejects NUL in %s", (_, name, input) =>
    expect(contract[name].safeParse(input).success).toBe(false),
  );
});

describe("review nits: blank device name and deep nesting", () => {
  test("FR-ONB-3 PairRequest rejects a whitespace-only device_name", () =>
    expect(
      contract.PairRequest.safeParse({
        ...requestFixtures.PairRequest,
        device_name: "   ",
      }).success,
    ).toBe(false));

  const nest = (depth: number): Record<string, unknown> => {
    let v: unknown = "x";
    for (let i = 0; i < depth; i++) v = [v];
    return { a: v };
  };

  test.each([
    ["content_json", "DocumentRegisterRequest", "content_json"],
    ["definitions", "FiltersUploadRequest", "definitions"],
  ] as const)(
    "FR-AGT-3 %s nested 100000 deep fails to parse instead of throwing",
    (_, name, key) => {
      const input = { ...requestFixtures[name], [key]: nest(100_000) };
      expect(() => contract[name].safeParse(input)).not.toThrow();
      expect(contract[name].safeParse(input).success).toBe(false);
    },
  );

  test("FR-AGT-3 content_json nested 32 deep is still accepted", () =>
    expect(
      contract.DocumentRegisterRequest.safeParse({
        ...requestFixtures.DocumentRegisterRequest,
        content_json: nest(32),
      }).success,
    ).toBe(true));
});

describe("FR-APR-3 WorkResponse approved_versions", () => {
  const [app] = responseFixtures.WorkResponse.applications;
  const parse = (patch: Record<string, unknown>) =>
    contract.WorkResponse.safeParse({
      login_requested_at: null,
      applications: [{ ...app, ...patch }],
    }).success;

  test("accepts null before Approve (status tailoring)", () =>
    expect(parse({ status: "tailoring", approved_versions: null })).toBe(true));
  test("accepts a doc_type -> version map (status approved)", () =>
    expect(
      parse({
        status: "approved",
        approved_versions: { resume: 2, cover_letter: 1 },
      }),
    ).toBe(true));
  test("is required (nullable, not optional): server always sends it", () => {
    const rest: Record<string, unknown> = { ...app };
    delete rest.approved_versions;
    expect(
      contract.WorkResponse.safeParse({
        login_requested_at: null,
        applications: [rest],
      }).success,
    ).toBe(false);
  });
  test.each([
    ["version 0", { resume: 0 }],
    ["negative version", { resume: -1 }],
    ["non-integer version", { resume: 1.5 }],
    ["string version", { resume: "2" }],
    ["transcript key", { transcript: 1 }],
    ["unknown doc_type key", { portfolio: 1 }],
    ["__proto__ key", JSON.parse('{"resume":2,"__proto__":1}') as unknown],
  ])("rejects %s", (_label, approved_versions) =>
    expect(parse({ approved_versions })).toBe(false),
  );
  test("still accepts unknown extra keys on the application entry", () =>
    expect(parse({ approved_versions: null, extra: 1 })).toBe(true));
});

describe("FR-ONB-3 PairResponse carries the Supabase public settings", () => {
  const ok = responseFixtures.PairResponse;
  const parse = (o: Record<string, unknown>) =>
    contract.PairResponse.safeParse({ ...ok, ...o });
  test("parses device_id, token, supabase_url, supabase_anon_key", () =>
    expect(contract.PairResponse.parse(ok)).toMatchObject({
      supabase_url: "https://abc.supabase.co",
      supabase_anon_key: "anon-public-key",
    }));
  test("accepts a trailing slash", () =>
    expect(parse({ supabase_url: "https://abc.supabase.co/" }).success).toBe(
      true,
    ));
  test("ignores unknown keys (stays loose)", () =>
    expect(parse({ extra: 1 }).success).toBe(true));
  test.each([
    ["http url", { supabase_url: "http://abc.supabase.co" }],
    ["not a url", { supabase_url: "abc" }],
    ["empty url", { supabase_url: "" }],
    ["bracket host", { supabase_url: "https://[" }],
    ["empty host", { supabase_url: "https:///" }],
    ["a path", { supabase_url: "https://abc.supabase.co/rest" }],
    ["a port", { supabase_url: "https://abc.supabase.co:99999" }],
    ["userinfo", { supabase_url: "https://u@abc.supabase.co" }],
    ["trailing newline", { supabase_url: "https://abc.supabase.co\n" }],
    ["empty anon key", { supabase_anon_key: "" }],
    ["non-string anon key", { supabase_anon_key: 1 }],
  ])("rejects %s", (_n, o) => expect(parse(o).success).toBe(false));
  test.each(["supabase_url", "supabase_anon_key"])("requires %s", (k) => {
    const rest: Record<string, unknown> = { ...ok };
    delete rest[k];
    expect(contract.PairResponse.safeParse(rest).success).toBe(false);
  });
});
