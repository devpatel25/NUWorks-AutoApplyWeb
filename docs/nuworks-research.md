# NUworks (Symplicity CSM) research notes

Status: **observed, one student account: read-only on Dec 3, 2026; one real submit and upload on Dec 13-14, 2026 (section 4).** Source: reverse-engineering session `cd1d0031-4c7e-4be0-b9de-154e6d5ff999` (REA + a logged-in Chrome). Apart from that one submit, nothing was submitted, favorited or changed. Treat every claim below as *observed once*, not guaranteed. Re-verify with fixtures before relying on a field.

Related: [PRD](PRD.md) section 3 (Playwright split), section 4 (FR-AGT-*), [api-contract.md](api-contract.md) (our own agent-to-app contract; different thing).

No cookies, tokens, document names, employer names or profile data are recorded here, on purpose (PRD section 7). Do not paste raw captures into the repo. Fixtures must be anonymised first.

## 1. How the app is built

- Portal: `https://northeastern-csm.symplicity.com/students/app/`.
- **Angular SPA** (entry `main-*.js`, lazy `chunk-*.js` under `src-x/dist/`), with the legacy Symplicity PHP stack still loaded beside it (jQuery, jQuery UI, YUI, TinyMCE, `jscache/*.js`). Some pages are hybrids.
- Client routes seen: `home`, `jobs`, `search`, `quicksearch`, `detail/:id`, `applied`, `favorites`, `discover`, `job_discovery`, `leads`, `employers`, `events`, `career-fairs`, `resources`, `profile`, `account`, `oci`, `unauthorized`.
- Job detail page URL: `/students/app/jobs/detail/{job_id}`.
- `/socketcluster/` appears as a route string (probably websocket push). Not needed by us.
- Google Analytics is called by the page. Apply clicks also post an internal analytics event (section 4).
- Bundle build hashes change on deploy, so never depend on chunk filenames or minified code.

## 2. Authentication and session

- Cookie-session based. Login is SSO + Duo done by the student. The SPA keeps the session alive via `POST /utils/updateSessionTimeout.php`.
- `GET /api/v2/auth/current-user` is called on every page load. It is the cheapest "am I still logged in" probe (expect a non-200 or redirect when expired; **unverified**, test it).
- This matches FR-AGT-2: save Playwright `storage_state` locally and reuse it. Not yet observed: session lifetime, idle timeout length, how expiry looks to a JSON call. Measure before choosing the check interval.
- Never log or upload cookies or storage state (hard rule, PRD section 7).

## 3. Read API (what the scraper uses)

All JSON, same cookie session. Both `v2` and `v3` are in use, so the agent must handle both.

| Purpose | Request | Notes |
| --- | --- | --- |
| Job list | `GET /api/v2/jobs?json_mode=read_only&enable_translation=false` | Paged: `page`, `perPage` (20 seen). Response is about 120 KB per page. |
| Job detail | `GET /api/v3/jobs/{job_id}` | Full posting plus apply requirements and `applied` flag. |
| Filters | `GET /api/v2/jobs/filters/students` | Filter definitions. |
| Discovery | `GET /api/v2/jobs/discovery` and `GET /api/v2/jobs/discovery/qualified-status?jobs=<ids>` | Recommendations and per-job eligibility. |
| Recent searches | `GET /api/v2/search/recent/keywords?context=students_jobs` (also `.../locations`) | |
| Saved agents | `GET /api/v2/agents?includeDefs=true` | |
| Student profile | `GET /api/v2/student/profile` | Personal data. Do not capture or store. |
| Display layout | `GET /api/v3/jobs/form-structure?form=student_job_display&object_id={id}` | Layout only, not the Apply form. |
| Related | `GET /api/v3/related-resources?sections=job` | |
| Nav / notifications | `GET /api/v3/my/navigation`, `GET /api/v2/my/notifications?includeAggregator=1` | Ignore. |

### 3.1 Job list response (`/api/v2/jobs`)

Top level: `{perPage, page, total, className:"job", models[], metadata, columns[]}`. `total` was 2818 unfiltered.

Each `models[]` entry has: `job_id`, `job_title`, `name` (the employer), `job_desc` (HTML), `job_location`, `job_type[]`, `symp_remote_onsite{}`, `postdate`, `deadline`, `jobs_iso_times{}`, `compensation_from`, `compensation_to`, `compensation_frequency`, `qualified`, `favorite`, `not_interested`, `visual_id`, `employer_logo`, `blind_flag`, `ocr_flag`, `ocr_model`.

- `job_id` is a **32-character hex string**. Use it as `jobs.nuworks_job_id` and the de-dup key (FR-AGT-3).
- `postdate` is the posting's own date. Our `first_seen_at` (when the agent first saw it) is a separate value and is what the speed metric uses.
- `qualified` is empty for eligible postings (first pass only, see 4.0.1) and `"Not Qualified"` for blocked ones (the Apply button is disabled for those). Filter these out before tailoring, so no resume is made for a job that can't be applied to.
- `job_desc` is HTML: strip it to text before sending it to `claude -p`, and treat it as untrusted (prompt-injection rule).
- Exact search query parameters (keyword, location, major, co-op cycle) are **not yet captured**. They need a typed-search capture. Until then, the agent can list broadly and filter locally against `search_configs`, at the cost of more pages per run.

### 3.2 Job detail response (`/api/v3/jobs/{job_id}`)

Fields seen: `job_title`, `job_desc` (HTML), `qualifications`, `job_emp{}` (employer profile, website, industry; nested `parent_org`), `location[]`, `job_type[]`, `compensation_*`, `hours_per_week`, `duration`, `job_start`, `job_end`, `application_deadline`, `major[]`, `screen_applicant_type[]` (the co-op cycle, e.g. a term like "2027 - Spring"), `resume_mode`, `documents_required[]`, `additional_documents[]`, `additional_documents_notes`, `applied` (bool).

- `applied` is a **server-side duplicate-submit signal**. Check it right before submitting, as a second guard behind our unique constraint (FR-APR-6).
- `application_deadline` was `null` on the one posting sampled. Do not assume it is set. For expiry (FR-APR-7) fall back to `deadline` from the list response, and treat "no deadline" as "never auto-expire, but re-check `applied` and the Apply button before submit".
- `resume_mode` was `"email,online"` on the sample. Some postings may be email-only or external. If `online` is not offered, report `failed` with a readable reason (FR-AGT-5), never attempt the email path.
- `documents_required[]` can demand a cover letter, transcript, work sample, etc. If a required document type is not one we produce, report `failed` with the reason.
- `screen_applicant_type[]` and `major[]` map to the `coop_cycle` and `majors` search config.

## 4. Apply flow (OBSERVED: one real submit, Dec 13-14 2026)

Dev did one real submit and one real upload on his own account with Playwright MCP. Fixtures: `agent/tests/fixtures/submit_*.json`. Resume-only posting. Headers and the `student{}` block of the response are not recorded.

1. **Apply** button opens a modal "Submit Your Application": **Resume** picklist (required), "or add a new resume", Cancel, Submit.
2. Opening it fires `POST /api/v3/student-activity` (204), `GET /api/v3/jobresumes/form-structure?position={job_id}&view=apply&form_view=apply` (twice) and `GET /api/v2/student/documents?all=1&json_mode=raw`.
3. **Submit:** `POST /api/v3/jobresumes`, JSON body exactly `{"position": "<job_id>", "resume": "<file_id>"}`. `resume` is the `file_id` from the chunk upload, **not** `student_document_id`, and not (unverified) the list's `uploadedFileId`.
   - Headers: `authorization: Basic <static value>`, `x-requested-system-user: students`, `content-type: application/json`, referer = job detail URL. The agent reads the value from the page's own requests at runtime. Never store it in git.
   - 200 response keys: `resume_id`, `position{job_id,job_title,_id,_label}`, `student{...}` (PII, never log), `resume{file_id,user_file_name,size,title,_id,_label}`, `cover_letter`, `transcript`, `writing_sample`, `eportfolio`, `student_employment` (all `{_id:null,_label:null}` when absent), `notes`, `additional_documents[]`, `external`. The response `resume.file_id` differs from the request value (the server re-ids its stored copy).
4. **Confirmation signals:** `GET /api/v3/jobs/{id}/my/application` returns 200 (keys `applicationId, documents, external, notes, submissionDate, show_promote_me`); `GET /api/v3/jobs/{id}` then has `applied: true`; UI shows an APPLIED badge, "View Application", and a dialog "Your application has been submitted ... Changing or removing these documents will not affect your application."
5. **Upload pipeline:**
   1. `POST /api/v3/files/chunk-file-upload` (200) returns `{"<user_file_name>": {file_id, size, filetype, user_file_name, url}}` (keyed by the file name, observed live 2026-12-16; not a top-level `file_id`).
   2. `POST /api/v3/student/documents?document_processed=true`, body `{document_label, document_type:"resume", uploaded_file:{file_id, size (string), filetype:"application/pdf", user_file_name, url:"/api/files/{file_id}"}}` (200).
   3. `GET /api/v3/student/documents/{student_document_id}/conversion-status` returns body `complete`.
   - UI "Add New Resume": file (drop or browse, max 64 MB), Label (required), Save (disabled until both set), then a "Processing your upload..." spinner that lags behind the server being ready.
   - Playwright MCP can only upload files under the repo or `.playwright-mcp`: copy there, delete after.
6. Other: `resume_mode` seen as `online,other` and `email,online`. `documents_required` was `[]` on both postings sampled.

### 4.0 Selectors and notes for D7 (#50)

Accessible roles and text seen in the Playwright MCP snapshot (prefer these over CSS; re-verify, the Angular build changes):

| Step | Role / name or text |
| --- | --- |
| Open modal | button `apply` |
| Modal | dialog `Apply to <employer>` |
| Pick document | combobox `Resume *` |
| Upload from modal | button `add a new resume` |
| Upload dialog | dialog `Add New Resume`: file button, textbox `Label *`, button `Save` (disabled until file and label set) |
| Submit | button `Submit` |
| Success | text `Your application has been submitted` |
| Not eligible | qualification block text `don't qualify for this job` (full text: "You don't qualify for this job because: ...") |

Notes: a fresh upload is auto-selected in the picklist. Prefer calling the JSON endpoints from the page context (steps 3 and 5) and use the UI only to read the Basic header and as a fallback. Wait for `conversion-status` `complete` rather than the spinner. Check document count against `maxDocumentsAllowed` before uploading.

### 4.0.1 `qualified` is unreliable

One posting returned `qualified: ""`, no `non_qualified_reason` and `application_deadline: null` from `/api/v3/jobs/{id}`, yet the page said "You don't qualify for this job because: Degree Level, Applicant Type", the Apply button opened no modal, and a deadline date showed on the page. A qualified posting showed no such block. So D7 must not rely on `qualified` alone: check the page's qualification block, or that the Apply modal actually opens, before tailoring or submitting. Take expiry from the page or list `deadline`, not `application_deadline`.

### 4.1 Documents endpoint metadata

`GET /api/v2/student/documents?all=1` returns `models[]` plus `metadata`: `maxDocumentsAllowed`, `allowedUploadFileSize`, `canUpload`, `documentsAllowed{}`, `documentInfo{}`, `allowQRCodeGeneration`, `notesField`. Each `models[]` entry is a document record (name, type, id, approval state). Never log document names.

### 4.2 Managing documents (delete, default) — from the second research pass

Source: the legacy Documents page, `GET /students/index.php?s=resume&ss=resumes` (server-rendered HTML, not the Angular app). Read-only: nothing was deleted or uploaded. Update as the research session adds more.

- Each document row has **View as PDF**, **Delete**, optionally **Generate QR Code**, and **Make Default**; the page has an **Add New** button and a Sort By picker.
- **Delete** is a link calling `confirmResDel(id)`, which shows a browser `confirm()` dialog and then navigates to `?mode=del&id=<document_id>`. That is a **state-changing GET** with no CSRF token seen in the snippet. Make Default is likewise `?mode=def&id=<document_id>`. Related: `?mode=add_to_portfolio&id=` and `?mode=remove_from_portfolio&id=`.
- The `id` in those links equals `student_document_id` from `GET /api/v2/student/documents` (19 of 19 matched), so the API list can be used to find the id of the one document to delete. The `uploadedFileId` field is a different id and did **not** match.
- Document record fields seen: `locked`, `approved`, `review_status`, `status`, `private`, `default`, plus a document type. In the sampled account all 19 documents were `locked=0`, `approved=1`, `review_status=None`, `status=Ready`, `private=0`, and one was `default`. Types seen: Resume (14), Other: See Job Description (2), Cover Letter (1), Writing / Work Sample or Portfolio (1), Unofficial Transcript (1).
- View-as-PDF links carry a long signed `key=` token. Never log or store those URLs.
- **Resolved (Dec 13-14):** a new upload arrives `approved=1`, `status=Ready`, `locked=0` (no review wait). NUworks's own confirmation text says changing or removing documents does not affect a submitted application (not tested by deleting). **Still unknown:** whether delete is blocked for `locked` documents, and what a 21st upload does (cap was 19, then 20 after the upload, `canUpload` still true).

Implication for the cap risk: the agent *can* free a slot programmatically, but deleting is destructive and irreversible. Only ever delete a document **the agent itself uploaded** (track its document ids locally), and never a student-owned document without explicit per-document confirmation.

## 5. Design risks (these change the architecture)

1. **Document cap.** `maxDocumentsAllowed` was **20** and the sampled student already had **19**. Uploading one tailored PDF per job exhausts the cap almost immediately. FR-AGT-5 forbids silently deleting the student's documents, so the design must choose one of:
   - reuse a single "agent resume" document slot and replace only that one document (needs the student's explicit one-time consent, and a check that it is the agent's own file), or
   - stop and report `failed` with "document cap reached, free a slot", or
   - show the student which documents to remove and let them confirm.
   Decided (CLAUDE.md, FR-AGT-5): delete only the agent's own tracked uploads; if there is still no room, report `failed`. The cap boundary itself is untested (20/20 with `canUpload` true). Read `maxDocumentsAllowed` and the document count at startup and before each submit.
2. **Document approval.** Resolved: a fresh upload arrives `approved=1` and is immediately selectable (section 4). The upload-per-job design holds.
3. **Eligibility.** Skip `qualified: "Not Qualified"` postings, and re-check just before submit. `qualified: ""` is not proof of eligibility (section 4.0.1).
4. **Apply method varies** (`resume_mode`): handle `online`, skip email/external with a readable `failed` reason.
5. **Two API versions** (v2 list, v3 detail): fixtures and the response parser must cover both.
6. **Large payloads.** The list is about 120 KB per page and total job count is in the thousands. Use `perPage`/`page` paging, stop at jobs older than the last seen `postdate`, and add randomized delays (FR-AGT-8).

## 6. What this means for our agent

- Scrape by intercepting or calling these JSON endpoints from inside the logged-in Playwright context (FR-AGT-3), not by reading HTML.
- Per run: list jobs (paged) → drop already-seen `job_id` → drop `qualified != ""` (first pass only: `""` is not proof of eligibility, see 4.0.1) → filter against `search_configs` → fetch detail only for new matches → check `resume_mode`, `documents_required`, `applied` → tailor → upload.
- Right before submit: re-fetch detail, confirm `applied` is false, confirm the deadline has not passed, confirm the document cap allows the upload.
- Report outcomes to our app through our own contract, never NUworks data beyond the fields in `jobs`.

## 7. Open questions (not yet researched)

- [ ] Typed-search query parameters (keyword, location, major, co-op cycle, sort).
- [x] Does a new upload need approval before it is selectable? No: `approved=1` on arrival (section 4).
- [x] The real `POST /api/v3/jobresumes` request and response bodies, and the confirmation. Observed (section 4).
- [ ] OQ-1 (partially answered): NUworks's dialog text says deleting a document does not affect a submitted application, but deletion was never tested. Gate for the doc-cap reset task; PRD section 9 stays open.
- [ ] A 21st upload at the cap (`canUpload` stayed true at 20/20). Check the count before uploading.
- [ ] Is the request `resume` always the chunk `file_id`, and does it equal the list's `uploadedFileId`? Verify before relying on the list.
- [ ] Session lifetime and how expiry looks to a JSON call.
- [ ] Rate limits or bot detection (none observed in one read-only session).
- [ ] Email-only and external apply postings: how common. Values seen so far: `online,other`, `email,online`.
- [ ] NUworks / Symplicity terms and Northeastern co-op policy on automated applying (PRD section 9, still open). Research here used the student's own account, read-only.

## 8. Handling the raw captures

The research session's scratch folder holds raw captures with personal data (profile response, document names, 20 real postings with favorite flags) and downloaded site JavaScript, and a debug Chrome with the logged-in session was left running with a remote-debugging port. These must be deleted and the browser closed when research ends. Only anonymised, hand-trimmed fixtures may enter the repo (e.g. `agent/tests/fixtures/`), with fictional employers and IDs.
