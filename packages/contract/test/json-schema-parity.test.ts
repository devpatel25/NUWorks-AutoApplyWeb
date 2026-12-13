// FR-AGT-3: the exported JSON Schema (what the Python agent validates with)
// accepts and rejects exactly what the Zod schemas (what the server uses) do.
import { Ajv2020, type AnySchema } from "ajv/dist/2020";
import addFormats from "ajv-formats";
import { describe, expect, test } from "vitest";
import { SCHEMAS } from "../src/agent-v1";
import { generateJsonSchemas } from "../scripts/export-json-schema";
import {
  requestFixtures,
  responseFixtures,
  validJob,
  validProject,
} from "./fixtures";

type Name = keyof typeof SCHEMAS;
const generated = generateJsonSchemas();
const ajv = new Ajv2020({ strict: false });
addFormats(ajv);

const verdicts = (name: Name, body: unknown) => ({
  zod: SCHEMAS[name].safeParse(body).success,
  json: ajv.validate(generated[name] as AnySchema, body),
});

const job = (patch: Record<string, unknown>) => ({
  jobs: [{ ...validJob, ...patch }],
  silent: false,
});
const config = responseFixtures.ConfigResponse;
const quietHours = (quiet_hours: unknown) => ({
  ...config,
  search_config: { ...config.search_config, quiet_hours },
});
const [app] = responseFixtures.WorkResponse.applications;
const workDoc = (patch: Record<string, unknown>) => ({
  applications: [{ ...app, documents: [{ ...app.documents[0], ...patch }] }],
});
const workApp = (patch: Record<string, unknown>) => ({
  applications: [{ ...app, ...patch }],
});
const doc = requestFixtures.DocumentRegisterRequest;
const HOST = "https://northeastern-csm.symplicity.com";
const EMOJI = "\u{1F600}"; // one code point, two UTF-16 units

const fixtureCases = Object.entries({
  ...requestFixtures,
  ...responseFixtures,
}).map(([name, body]) => [name as Name, "valid fixture", body, true] as const);

const edgeCases: (readonly [Name, string, unknown, boolean])[] = [
  [
    "JobsUploadRequest",
    "url port 99999",
    job({ url: `${HOST}:99999/` }),
    false,
  ],
  [
    "JobsUploadRequest",
    "url userinfo",
    job({ url: "https://x@evil.example/" }),
    false,
  ],
  [
    "JobsUploadRequest",
    "url trailing newline",
    job({ url: `${HOST}/jobs\n` }),
    false,
  ],
  ["JobsUploadRequest", "url bad escape", job({ url: `${HOST}/a%zz` }), false],
  ["JobsUploadRequest", "url pipe", job({ url: `${HOST}/a|b` }), false],
  [
    "JobsUploadRequest",
    "url query and fragment",
    job({ url: `${HOST}/a?b=1&c=%20#d` }),
    true,
  ],
  ["JobsUploadRequest", "blank title", job({ title: " \t " }), false],
  ["JobsUploadRequest", "ideographic space title", job({ title: "　" }), false],
  ["JobsUploadRequest", "NUL in title", job({ title: "a\u0000b" }), false],
  [
    "JobsUploadRequest",
    "HTML in description",
    job({ description: "<p>x</p>" }),
    false,
  ],
  [
    "JobsUploadRequest",
    "bare < in description",
    job({ description: "a < b" }),
    true,
  ],
  [
    "JobsUploadRequest",
    "500 emoji title",
    job({ title: EMOJI.repeat(500) }),
    true,
  ],
  [
    "JobsUploadRequest",
    "501 emoji title",
    job({ title: EMOJI.repeat(501) }),
    false,
  ],
  [
    "JobsUploadRequest",
    "job id trailing newline",
    job({ nuworks_job_id: `${validJob.nuworks_job_id}\n` }),
    false,
  ],
  [
    "JobsUploadRequest",
    "postdate trailing newline",
    job({ postdate: "2026-12-06T15:00:00Z\n" }),
    false,
  ],
  [
    "JobsUploadRequest",
    "postdate non-ASCII digits",
    job({ postdate: "٢٠٢٦-12-06T15:00:00Z" }),
    false,
  ],
  [
    "JobsUploadRequest",
    "postdate Feb 30",
    job({ postdate: "2026-02-30T00:00:00Z" }),
    false,
  ],
  [
    "JobsUploadRequest",
    "postdate with offset",
    job({ postdate: "2026-12-06T15:00:00.123+05:30" }),
    true,
  ],
  [
    "JobsUploadRequest",
    "duplicate required doc",
    job({ required_docs: ["resume", "resume"] }),
    false,
  ],
  ["JobsUploadRequest", "fractional score", job({ score: 2.5 }), false],
  [
    "JobsUploadRequest",
    "6 jobs",
    { jobs: Array(6).fill(validJob), silent: false },
    false,
  ],
  ["JobsUploadRequest", "extra top-level key", { ...job({}), extra: 1 }, false],
  ["JobsUploadRequest", "extra job key", job({ extra: 1 }), false],
  [
    "ProjectsUploadRequest",
    "README 8001 chars",
    { projects: [{ ...validProject, readme_excerpt: "a".repeat(8001) }] },
    false,
  ],
  [
    "ProjectsUploadRequest",
    "blank project title",
    { projects: [{ ...validProject, title: "" }] },
    false,
  ],
  [
    "PairRequest",
    "code of 4 emoji (8 UTF-16 units)",
    { ...requestFixtures.PairRequest, code: EMOJI.repeat(4) },
    false,
  ],
  [
    "PairRequest",
    "code of 9 chars",
    { ...requestFixtures.PairRequest, code: "AB12CD345" },
    false,
  ],
  [
    "DocumentRegisterRequest",
    "application_id trailing newline",
    { ...doc, application_id: `${doc.application_id}\n` },
    false,
  ],
  [
    "DocumentRegisterRequest",
    "pdf_path trailing newline",
    { ...doc, pdf_path: `${doc.pdf_path}\n` },
    false,
  ],
  [
    "DocumentRegisterRequest",
    "transcript doc_type",
    { ...doc, doc_type: "transcript" },
    false,
  ],
  [
    "StatusUpdateRequest",
    "null reason on submitted",
    { status: "submitted", failure_reason: null },
    true,
  ],
  [
    "StatusUpdateRequest",
    "null reason on failed",
    { status: "failed", failure_reason: null },
    false,
  ],
  [
    "StatusUpdateRequest",
    "empty reason on failed",
    { status: "failed", failure_reason: "" },
    false,
  ],
  [
    "StatusUpdateRequest",
    "reason on submitted",
    { status: "submitted", failure_reason: "x" },
    false,
  ],
  ["StatusUpdateRequest", "non-agent target", { status: "approved" }, false],
  [
    "HeartbeatRequest",
    "unknown session state",
    { ...requestFixtures.HeartbeatRequest, nuworks_session: "unknown" },
    false,
  ],
  [
    "ConfigResponse",
    "quiet hours 99:99",
    quietHours({ start: "99:99", end: "07:00" }),
    false,
  ],
  [
    "ConfigResponse",
    "quiet hours 24:00",
    quietHours({ start: "24:00", end: "07:00" }),
    false,
  ],
  [
    "ConfigResponse",
    "quiet hours trailing newline",
    quietHours({ start: "22:00\n", end: "07:00" }),
    false,
  ],
  [
    "ConfigResponse",
    "quiet hours 23:59",
    quietHours({ start: "23:59", end: "00:00" }),
    true,
  ],
  [
    "ConfigResponse",
    "quiet hours extra key",
    quietHours({ start: "22:00", end: "07:00", tz: "UTC" }),
    true,
  ],
  ["ConfigResponse", "extra top-level key", { ...config, extra: 1 }, true],
  [
    "WorkResponse",
    "transcript document",
    workDoc({ doc_type: "transcript" }),
    false,
  ],
  ["WorkResponse", "extra document key", workDoc({ extra: 1 }), true],
  ["OkResponse", "extra key", { ok: true, extra: 1 }, true],
  // FR-APR-3: approved_versions on each applications[] entry
  [
    "WorkResponse",
    "approved_versions null",
    workApp({ approved_versions: null }),
    true,
  ],
  [
    "WorkResponse",
    "approved_versions valid map",
    workApp({
      status: "approved",
      approved_versions: { resume: 2, cover_letter: 1 },
    }),
    true,
  ],
  [
    "WorkResponse",
    "approved_versions empty map",
    workApp({ approved_versions: {} }),
    true,
  ],
  [
    "WorkResponse",
    "approved_versions version 0",
    workApp({ approved_versions: { resume: 0 } }),
    false,
  ],
  [
    "WorkResponse",
    "approved_versions string version",
    workApp({ approved_versions: { resume: "2" } }),
    false,
  ],
  [
    "WorkResponse",
    "approved_versions float version",
    workApp({ approved_versions: { resume: 1.5 } }),
    false,
  ],
  [
    "WorkResponse",
    "approved_versions transcript key",
    workApp({ approved_versions: { transcript: 1 } }),
    false,
  ],
  [
    "WorkResponse",
    "approved_versions unknown doc_type key",
    workApp({ approved_versions: { portfolio: 1 } }),
    false,
  ],
  [
    "WorkResponse",
    "approved_versions missing",
    workApp({ approved_versions: undefined }),
    false,
  ],
  // Zod's record silently drops an own "__proto__" key; JSON Schema rejects it.
  [
    "WorkResponse",
    "approved_versions __proto__ key (JSON.parse)",
    workApp({
      approved_versions: JSON.parse('{"resume":2,"__proto__":1}') as unknown,
    }),
    false,
  ],
];

describe("FR-AGT-3 Zod and the exported JSON Schema agree", () => {
  test.each([...fixtureCases, ...edgeCases])(
    "%s: %s",
    (name, _label, body, expected) =>
      expect(verdicts(name, body)).toEqual({ zod: expected, json: expected }),
  );
});

// JSON Schema cannot express these; the server (Zod) rejects them and the
// Python agent must check them itself. Listed in docs/api-contract.md.
describe("FR-AGT-3 server-only rules: Zod rejects, JSON Schema accepts", () => {
  test.each<[Name, string, unknown]>([
    [
      "DocumentRegisterRequest",
      "content_json over 100 KB",
      { ...doc, content_json: { t: "a".repeat(100_001) } },
    ],
    [
      "DocumentRegisterRequest",
      "NUL inside content_json",
      { ...doc, content_json: { a: ["\u0000"] } },
    ],
    [
      "DocumentRegisterRequest",
      "pdf_path for another application",
      {
        ...doc,
        pdf_path: doc.pdf_path.replace(
          doc.application_id,
          "00000000-0000-4000-8000-000000000000",
        ),
      },
    ],
    [
      "FiltersUploadRequest",
      "NUL inside definitions",
      { ...requestFixtures.FiltersUploadRequest, definitions: { k: "\u0000" } },
    ],
  ])("%s: %s", (name, _label, body) =>
    expect(verdicts(name, body)).toEqual({ zod: false, json: true }),
  );
});
