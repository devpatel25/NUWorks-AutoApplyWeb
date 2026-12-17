// FR-AGT-3 / FR-ONB-3 agent contract, /api/agent/v1. Plan Task 3 table and docs/api-contract.md.
// snake_case everywhere so the Python agent shares the names. Breaking changes go to /v2.
import { z } from "zod";
import { TRANSITIONS } from "./status";
import { NOT_BLANK, text } from "./text";

const datetime = z.iso.datetime({ offset: true });
const id = z.uuid();
const jsonObject = z.record(z.string(), z.unknown());
// Same rule for every key and value of request JSON, plus a depth cap so a
// body of nested "[[[[" cannot overflow the stack (here or in JSON.stringify).
// Iterative on purpose. Refinements are not in the JSON Schema export: the
// server enforces them.
const JSON_MAX_DEPTH = 64;
const jsonProblem = (root: unknown): "nul" | "depth" | null => {
  const stack: [unknown, number][] = [[root, 0]];
  for (let item = stack.pop(); item; item = stack.pop()) {
    const [v, depth] = item;
    if (typeof v === "string") {
      if (v.includes("\0")) return "nul";
    } else if (typeof v === "object" && v !== null) {
      if (depth >= JSON_MAX_DEPTH) return "depth";
      for (const [k, x] of Object.entries(v)) {
        if (k.includes("\0")) return "nul";
        stack.push([x, depth + 1]);
      }
    }
  }
  return null;
};
// abort: true so later refinements (the size check) never see a too-deep value.
const requestJson = jsonObject
  .refine((v) => jsonProblem(v) !== "depth", {
    message: `JSON is nested deeper than ${JSON_MAX_DEPTH} levels`,
    abort: true,
  })
  .refine((v) => jsonProblem(v) !== "nul", "NUL characters are not allowed");
const CONTENT_JSON_MAX_BYTES = 100_000;
// NUworks job ids are 32 lowercase hex chars (Symplicity).
const nuworksJobId = z.string().regex(/^[0-9a-f]{32}$/);
// ponytail: size caps protect the 500 MB free-tier DB; raise them if real data needs it.
const short = text(500);
const tags = z.array(text(100)).max(100);
const title = (s: z.ZodString) => s.regex(NOT_BLANK, "Must not be blank");
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export const DocType = z.enum([
  "resume",
  "cover_letter",
  "work_sample",
  "transcript",
]);
export const NuworksSessionState = z.enum(["ok", "expired"]);
// The transcript is the student's own NUworks upload, never generated (FR-TLR-9).
const GeneratedDocType = DocType.exclude(["transcript"]);
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

const Project = z.strictObject({
  repo_full_name: short,
  title: title(short),
  description: text(2000),
  readme_excerpt: text(8000),
  languages: tags,
  topics: tags,
  first_commit_at: datetime,
  last_commit_at: datetime,
});

// Job text is plain text: the agent strips HTML before upload, so this is a
// backstop (A03). "<" starts a tag when followed by "/", "!" or "?", or by a
// known HTML tag name and then HTML whitespace, "/" or ">". Plain-text "<"
// passes: "List<T>", "a<b", "C<5", "We <3 robots".
// Every element in the WHATWG HTML index, plus obsolete ones browsers still
// parse and the svg/math roots.
// ponytail: fixed tag list; custom elements (<my-el>) pass, and a tag name
// used as text ("Foo<U>", "Foo<S>", "a<b c") is rejected.
const TAGS = `
  a abbr address area article aside audio b base bdi bdo blockquote body br
  button canvas caption cite code col colgroup data datalist dd del details
  dfn dialog div dl dt em embed fieldset figcaption figure footer form
  h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe img input ins kbd
  label legend li link main map mark math menu meta meter nav noscript object
  ol optgroup option output p param picture pre progress q rp rt ruby s samp
  script search section select selectedcontent slot small source span strong
  style sub summary sup svg table tbody td template textarea tfoot th thead
  time title tr track u ul var video wbr
  acronym applet basefont bgsound big blink center dir font frame frameset
  image isindex keygen listing marquee menuitem multicol nextid nobr noembed
  noframes plaintext rb rtc spacer strike tt xmp
`
  .trim()
  .split(/\s+/);
// JSON Schema has no regex flags, so spell case-insensitivity out as [Bb]
// classes, and list HTML whitespace instead of \s, so Python's re matches
// exactly what JS does.
const ci = (name: string) =>
  name.replace(/[a-z]/g, (c) => `[${c.toUpperCase()}${c}]`);
const TAG_START = new RegExp(
  `^(?![\\s\\S]*<([/!?]|(${TAGS.map(ci).join("|")})[\\t\\n\\f\\r />]))`,
);
const plain = (max: number) =>
  text(max).regex(
    TAG_START,
    "HTML markup is not allowed: no tags, comments, <! or <? declarations",
  );
// Job data is untrusted and the feed renders the url as a link (A03, A10):
// https on the NUworks host, a path starting with / (the DB check on jobs.url requires it),
// no userinfo or port, RFC 3986 characters only.
const urlChar = "[-A-Za-z0-9._~!$&'()*+,;=:@/]|%[0-9A-Fa-f]{2}";
const JOB_URL = new RegExp(
  `^https://northeastern-csm\\.symplicity\\.com/(${urlChar})*(\\?(${urlChar}|\\?)*)?(#(${urlChar}|\\?)*)?$`,
);

const Job = z.strictObject({
  nuworks_job_id: nuworksJobId,
  title: title(plain(500)),
  employer: plain(500),
  location: plain(500),
  deadline: datetime.nullish(),
  postdate: datetime,
  description: plain(50000),
  url: z.string().max(2048).regex(JOB_URL).meta({ format: "uri" }),
  score: z.int().min(0).max(100),
  matched_terms: tags,
  required_docs: z
    .array(DocType)
    .max(4)
    .refine((d) => new Set(d).size === d.length, "Duplicate document type")
    .meta({ uniqueItems: true }),
  manual_reason: short.nullish(),
});

// --- requests (agent -> app) ---
export const PairRequest = z.strictObject({
  code: z.string().length(8),
  device_name: title(short),
});
export const FiltersUploadRequest = z.strictObject({
  definitions: requestJson,
  fetched_at: datetime,
});
export const ProjectsUploadRequest = z.strictObject({
  projects: z.array(Project).max(100),
});
export const JobsUploadRequest = z.strictObject({
  // Vercel's body limit is 4.5 MB. Worst case is 12 bytes per code point (an
  // emoji as Python json.dumps escapes it), so 5 max-size jobs are ~3.7 MB.
  jobs: z.array(Job).max(5),
  silent: z.boolean(),
});
export const DocumentRegisterRequest = z
  .strictObject({
    application_id: id,
    doc_type: GeneratedDocType,
    // Size is a refinement, so not in the JSON Schema export: the server enforces it.
    content_json: requestJson
      .refine(
        (v) =>
          new TextEncoder().encode(JSON.stringify(v)).length <=
          CONTENT_JSON_MAX_BYTES,
        "content_json is at most 100 KB",
      )
      .meta({
        description: `At most ${CONTENT_JSON_MAX_BYTES} bytes as UTF-8 JSON. JSON Schema cannot express this; the server checks it.`,
      }),
    // {user_id}/{application_id}/{doc_type}.pdf in the private resumes bucket.
    // The route must still check the prefix equals the token's user_id (A01).
    pdf_path: z
      .string()
      .regex(
        new RegExp(
          `^${UUID}/${UUID}/(${GeneratedDocType.options.join("|")})\\.pdf$`,
        ),
      ),
    version: z.int().min(1),
    profile_version: z.int().min(0),
  })
  // Not in the JSON Schema export (refinements are dropped): the server checks it.
  .refine(
    (b) => b.pdf_path.endsWith(`/${b.application_id}/${b.doc_type}.pdf`),
    {
      path: ["pdf_path"],
      message: "pdf_path must match application_id and doc_type",
    },
  );
// A union, not .refine(): refinements are dropped by z.toJSONSchema, and the
// Python agent must enforce "failure_reason required when failed" too.
type AgentRow = Extract<(typeof TRANSITIONS)[number], { actor: "agent" }>;
// Statuses the agent may report, read from the FR-APR-5 table so the two cannot drift.
const AgentTarget = z.enum([
  ...new Set(
    TRANSITIONS.filter((t): t is AgentRow => t.actor === "agent").map(
      (t) => t.to,
    ),
  ),
]);

export const StatusUpdateRequest = z.discriminatedUnion("status", [
  // null as well as absent: Pydantic sends unset optionals as null.
  z.strictObject({
    status: AgentTarget.exclude(["failed"]),
    failure_reason: z.null().optional(),
  }),
  z.strictObject({
    status: z.literal("failed"),
    failure_reason: text(1000).min(1),
  }),
]);
export const UploadsRecordRequest = z.strictObject({
  uploads: z
    .array(
      z.strictObject({
        nuworks_document_id: text(100),
        application_id: id.nullish(),
        is_transcript: z.boolean(),
      }),
    )
    .max(100),
  deleted_ids: z.array(text(100)).max(100),
});
export const HeartbeatRequest = z.strictObject({
  last_scrape_at: datetime.nullable(),
  version: text(50),
  nuworks_session: NuworksSessionState,
});

// --- responses (app -> agent) ---
// Loose, not strict: an older agent must still parse a newer server reply (D3).
export const PairResponse = z.looseObject({
  device_id: id,
  token: z.string(),
  // Public NEXT_PUBLIC_* values the agent needs for Realtime/Storage (FR-ONB-3).
  // An https origin, what createClient takes: host labels only, no port, userinfo or path.
  supabase_url: z
    .string()
    .regex(/^https:\/\/[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\/?$/)
    .meta({ format: "uri" }),
  supabase_anon_key: z.string().min(1),
});
export const SessionResponse = z.looseObject({
  access_token: z.string(),
  expires_at: datetime,
});
export const ConfigResponse = z.looseObject({
  search_config: z.looseObject({
    nuworks_filters: jsonObject,
    filter_version: z.int().min(0),
    posted_within_days: z.union([
      z.literal(7),
      z.literal(14),
      z.literal(30),
      z.literal(60),
    ]),
    exclude_keywords: z.array(z.string()),
    exclude_companies: z.array(z.string()),
    coop_cycle: z.string().nullable(),
    check_interval_min: z.int().min(1),
    quiet_hours: z
      .looseObject({
        start: z.string().regex(TIME),
        end: z.string().regex(TIME),
      })
      .nullable(),
  }),
  // ponytail: open object until FR-TLR-1 defines the profile editor schema.
  profile: jsonObject,
  profile_version: z.int().min(0),
  projects: z.array(z.looseObject(Project.shape)),
  transcript_added: z.boolean(),
});
export const JobsUploadResponse = z.looseObject({
  created: z.array(id),
  duplicates: z.array(z.string()),
});
export const WorkResponse = z.looseObject({
  // FR-AGT-2: when the student tapped "Log in to NUworks" (null = no request).
  // A heartbeat with nuworks_session "ok" clears it on the server. The agent
  // logs in only for a timestamp newer than the last one it handled.
  login_requested_at: datetime.nullable(),
  applications: z.array(
    z.looseObject({
      id,
      job_id: id,
      nuworks_job_id: nuworksJobId,
      status: z.enum(["tailoring", "approved"]),
      updated_at: datetime,
      // FR-APR-3: doc_type -> version stored by Approve; null until then. The
      // agent submits only if documents[].version still match. partialRecord:
      // z.record with an enum key would demand every doc_type. Zod's record
      // silently drops an own "__proto__" key that JSON Schema's propertyNames
      // rejects, so refuse it first; the pipe exports only the record schema.
      approved_versions: z
        .unknown()
        .refine(
          (v) => !(typeof v === "object" && v && Object.hasOwn(v, "__proto__")),
          "Unknown doc_type key",
        )
        .pipe(z.partialRecord(GeneratedDocType, z.int().min(1)))
        .nullable(),
      documents: z.array(
        z.looseObject({
          id,
          doc_type: GeneratedDocType,
          version: z.int().min(1),
          pending_request: z.enum(["none", "redo", "edit"]),
          redo_note: z.string().nullish(),
          content_json: jsonObject.nullish(),
        }),
      ),
    }),
  ),
});
export const DocumentRegisterResponse = z.looseObject({ document_id: id });
export const OkResponse = z.looseObject({ ok: z.literal(true) });

/** Every exported schema by name: the JSON Schema export iterates this, not the module. */
export const SCHEMAS = {
  DocType,
  NuworksSessionState,
  PairRequest,
  FiltersUploadRequest,
  ProjectsUploadRequest,
  JobsUploadRequest,
  DocumentRegisterRequest,
  StatusUpdateRequest,
  UploadsRecordRequest,
  HeartbeatRequest,
  PairResponse,
  SessionResponse,
  ConfigResponse,
  JobsUploadResponse,
  WorkResponse,
  DocumentRegisterResponse,
  OkResponse,
} as const;
