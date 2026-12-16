# PRD — NUworks Auto-Apply (P3)

Dec 3, 2026 · @Dev Patel

## 1. Overview and goals

NUworks Auto-Apply lets any Northeastern student apply to NUworks postings within hours of them going live. A local agent on the student's laptop scrapes NUworks and ranks matching postings. When the student taps Tailor, it prepares every document the posting asks for with Claude, and waits. The student approves each application from their phone, then the agent submits. This is the CS6983 AI Coding Project 3 (pair project, 200 pts, due Dec 16, 2026). It generalizes Dev's personal `nuworks-autoapply` pipeline into a product another student can set up and use.

**Problem.** Good co-op postings on NUworks fill fast. Applying well takes a tailored resume per posting, which takes time, so students either apply late or apply with a generic resume. NUworks has no public API, so a student can't automate any of this without browser automation.

**Product positioning.** Approval-gated auto-submit: nothing is submitted without the student's explicit approval of that specific application. State this exact framing in the proposal, README and video.

**Goals, in priority order** (this order decides what leads the pitch and what gets built first):

1. Apply within hours of a posting going live.
2. More interviews per application, through better tailoring.
3. Hours saved per week versus manual applying.
4. Never lose track of what was applied to and its status.

**Success metrics** (all shown on the analytics page):

| Goal | Metric | How it is measured |
| --- | --- | --- |
| Speed | Median hours from posting first seen to submitted | `jobs.first_seen_at` to `applications.submitted_at` |
| Interviews | Interview rate per submitted application | Outcomes the student marks (interview / reject / ghosted) |
| Time saved | Estimated hours saved per week | Submitted count × a configurable minutes-per-manual-application estimate |
| Tracking | Share of submitted applications with an outcome marked | Applications with a non-null outcome ÷ submitted |

**Non-goals for P3:**

- Auto-applying without per-application approval (no score thresholds, no timeouts).
- Job boards other than NUworks, or students outside Northeastern.
- Other user roles (advisors, mentors, admins).
- Reading email to detect outcomes. Outcomes are marked manually.
- Hosting the browser automation in the cloud, or storing any NUworks credentials or sessions server-side.
- A separate public demo mode with mock jobs (the video shows a real run on the hosted app, and the seeded demo student exists only on the local stack).

## 2. Users, feature areas and flow

The only user role is a Northeastern student with a NUworks account and a university Claude account. P3's "2+ user roles or distinct feature areas" requirement is met with three feature areas: **Tailoring**, **Approvals** and **Analytics**, plus onboarding and settings.

**User stories**

- As a student, I sign in with a 6-digit code emailed to my @northeastern.edu address; no other address can sign in.
- As a student, I build my structured profile once (education, experience, projects, skills) so every resume is tailored from clean data.
- As a student, I set my filters once (NUworks' own filters plus excluded keywords and companies, a posted-within window, check interval and quiet hours) and the app remembers them.
- As a student, I install the local agent, pair it with my account, and log in to NUworks once with SSO and Duo.
- As a student, I see matching postings in a feed sorted by how well they match my profile, and get a push within minutes of a new one going live.
- As a student, I tap Tailor on a posting worth it, and the agent prepares every document it requires: resume, cover letter, work sample from my real projects, and my transcript.
- As a student, I review the posting next to the tailored documents, redo any with a short note or edit its text, then tap Approve or Skip.
- As a student, I see each application move from approved to submitted (or failed, with the reason).
- As a student, I get a nudge about 7–10 days after applying and mark the outcome in one tap: interview, reject or ghosted.
- As a student, I see my speed, interview rate, time saved and tracking coverage on an analytics page.

**End-to-end flow**

1. Student signs in on the web app with a 6-digit code emailed to their @northeastern.edu address, completes the profile, installs the PWA and enables push.
2. Student installs the local agent on their laptop, pairs it with a one-time code from the web app, and logs in to NUworks (SSO + Duo) in the agent's browser. The agent saves the session locally, fetches NUworks' filter options and the student's public GitHub projects.
3. Student picks filters (NUworks' filters plus our extras) and ticks which GitHub projects count. The first scrape covers postings from the last 30 days and fills the feed without notifications.
4. On its schedule, the agent reads new postings from the intercepted Symplicity JSON, filters them, scores them by keyword overlap with the profile, and uploads them. The app pushes each new match.
5. Student taps Tailor or Skip. On Tailor, the agent generates each required document with `claude -p`, renders the PDFs and uploads them to the app.
6. Student reviews the documents, redoes or edits any, and taps Approve.
7. The agent receives the approval (Supabase Realtime, with polling as a fallback), submits the application on NUworks, and reports submitted or failed.
8. About 7–10 days later the app nudges the student to mark the outcome. Analytics update.

## 3. Architecture and tech stack

The system has two halves joined by Supabase. The **local agent** runs on each student's laptop and does everything that needs NUworks or Claude: scraping, tailoring, submitting. The **web app** on Vercel is the control panel: profile, approvals, analytics, push. NUworks credentials, SSO/Duo sessions and Claude logins never leave the laptop.

| Component | Runs on | Responsibility | Talks to |
| --- | --- | --- | --- |
| Web app (Next.js) | Vercel Hobby | Auth, profile editor, search config, approval screen, analytics, agent pairing, push subscriptions | Supabase (DB, Auth, Storage, Realtime) |
| Supabase | Supabase Free | Postgres + RLS, email-code auth, document PDF storage, realtime events to the agent | Web app, local agent |
| Local agent (Python) | Student's laptop | NUworks login + scrape, filtering and scoring, GitHub project fetch, document generation via `claude -p`, PDF render, document cap, submit | NUworks (Playwright), GitHub public API, Claude Code CLI, Supabase |
| Vercel Cron | Vercel | Daily outcome nudges, old-PDF cleanup | Supabase, Web Push |
| Web Push | Browser push services | Phone alerts for new matches and nudges | Web app service worker |

**Tech stack (locked)**

| Layer | Choice |
| --- | --- |
| Web framework | Next.js (App Router) + TypeScript |
| UI | Tailwind CSS + shadcn/ui; installable PWA with a service worker |
| Database | Supabase Postgres with Row Level Security on every table |
| Auth | Supabase Auth email OTP (6-digit code) through a free custom SMTP sender, limited to @northeastern.edu |
| File storage | Supabase Storage, private bucket for resume PDFs |
| Realtime | Supabase Realtime for approval events to the agent |
| Data access | Drizzle ORM for schema and migrations (or supabase-js); migrations committed to git |
| Validation | Zod schemas shared by forms, API routes and the agent contract (exported as JSON Schema for Python) |
| Push | Web Push API with VAPID keys (`web-push` package) |
| Scheduled jobs | Vercel Cron (once a day) |
| Local agent | Python 3, Playwright (Python library), `supabase-py`, `claude -p` for tailoring, LaTeX or HTML-to-PDF rendering |
| Testing | Vitest, Playwright E2E for the web app, pytest for the agent; fast-check and Stryker as bonus |
| CI/CD | GitHub Actions + Vercel preview deploys |
| Dev-time MCP | Playwright MCP in `.mcp.json`, used to explore NUworks |

**Playwright split (decided).** Playwright MCP is used only at development time, inside Claude Code, to map the NUworks workflow (search, posting detail, Apply form, attachments, document cap, confirmation screens, JSON endpoints). Findings become deterministic code and recorded JSON fixtures. The production agent uses the Playwright Python library with fixed, tested selectors, never an LLM driving the browser. `playwright codegen` and HAR recording support the research.

**Free-tier constraints (hard requirement: $0 to keep the app live)**

- Supabase Free: 2 active projects (use one for production, one for staging and preview deploys), 500 MB database, 1 GB storage, 50,000 auth MAU, 200 concurrent realtime connections.
- Free Supabase projects pause after about a week of low activity. Data is kept; resume from the dashboard. Check it is active before grading and the showcase.
- Storage is the tightest limit. A daily cleanup job deletes PDFs only for finished applications (submitted, expired, and skipped past the deadline).
- Vercel Hobby is non-commercial only, and Hobby cron jobs run at most once a day. Anything time-sensitive is driven by the agent, not cron.
- Tailoring costs nothing to the project: each student's agent uses their own university Claude account through `claude -p`.
- Login codes need a custom SMTP sender: Supabase's built-in one mails only the project's team members, 2 emails an hour. Use a free sender; credentials live only in the Supabase dashboard.
- GitHub Actions on a public repo is free. No other paid services.

## 4. Functional requirements

Requirements are numbered so tests, issues and PRs can reference them (for example `FR-APR-3`). P0 must ship by Dec 16; P1 ships if time allows and is labeled beta.

**Onboarding and settings (ONB)**

- FR-ONB-1 (P0): Sign in with a 6-digit code emailed through Supabase Auth (email OTP, custom SMTP). Refuse any address not ending in @northeastern.edu, both in the UI before a code is sent and server-side: a Supabase "before user created" auth hook blocks creating the account at all, even when Auth is called directly with the anon key. `profiles.email` is copied from `auth.users.email`, never written by the client, and keeps its domain check.
- FR-ONB-2 (P0): Guided setup: profile, install the PWA and enable push, pair the agent, NUworks login on the laptop, GitHub projects, filters. Progress persists between sessions; after setup the app opens on the feed.
- FR-ONB-3 (P0): Agent pairing. The web app shows a short-lived one-time code (10 minutes, single use). The agent exchanges it for a device token. Students can see and revoke their devices.
- FR-ONB-4 (P0): Filters: NUworks' own filter options (fetched by the agent after NUworks login), plus posted within N days (7, 14, 30 or 60; default 30), excluded keywords and companies, check interval and quiet hours. Saved once and editable in Settings; a change triggers a silent re-scan of the posted-within window.
- FR-ONB-5 (P1): Delete account, which removes all rows and stored files for that student.
- FR-ONB-6 (P0): When the saved co-op cycle's term has passed, the daily cron sends a push and the app shows a banner asking the student to update the filter.

**Tailoring (TLR)**

- FR-TLR-1 (P0): Structured profile editor: contact, education, experience, projects, skills, links. Validated with Zod. This is the base resume for scoring and generation.
- FR-TLR-2 (P1, beta): Upload a PDF resume; parse it into a draft structured profile the student reviews and confirms.
- FR-TLR-3 (P1, beta): Upload LaTeX resume source; parse it into a draft structured profile the student reviews and confirms.
- FR-TLR-4 (P0): On Tailor, the agent generates every document the posting requires with independent generators (resume, cover letter, work sample). Each has its own `claude -p` prompt and JSON output schema and renders to PDF. Generators run one at a time.
- FR-TLR-5 (P0): No fabrication. Generated content may only use the profile, ticked GitHub projects and manual project entries; a deterministic check blocks anything not traceable to them. Student edits are not blocked; the app warns about claims not found in the profile.
- FR-TLR-6 (P0): Each generated document stores its structured content and its PDF in Supabase Storage. Only the latest version is kept.
- FR-TLR-7 (P0): On the review screen the student can redo any document with a one-line note, or edit its text; the agent regenerates or re-renders it.
- FR-TLR-8 (P0): Work-sample sources: the student's public GitHub repos (read by username; the student ticks which count) plus manual entries for work not on GitHub.
- FR-TLR-9 (P0): Transcript: the student adds it once; the agent uploads it to NUworks once as the student's own document and reuses it for every job that needs it. The app stores only a flag, never the file.
- FR-TLR-10 (P0): A posting's "Other: See Job Description" requirement is mapped to a known document type when the description clearly asks for one. Otherwise, or when a required document can't be supplied or online applying isn't offered, the card shows Open on NUworks instead of Tailor.

**Approvals (APR)**

- FR-APR-1 (P0): One web push per new matching posting, only after setup and the first scrape are done. First-scrape and re-scan matches are silent. Pushes during quiet hours are held and sent when they end, as one summary if several piled up.
- FR-APR-2 (P0): Feed and review screen, mobile-first. Each card shows title, employer, location, deadline, keyword score and matched terms, with Tailor and Skip, sorted by score; the score never hides a job. Skipped jobs move to a Skipped tab and can be restored (`skipped → new_match`) until the deadline. The review screen shows the posting next to every generated document.
- FR-APR-3 (P0): Every submission requires an explicit Approve on that specific application, covering exactly the document versions on screen. Approve is disabled while any document is regenerating, and the database refuses it while any document has a pending Redo or Edit. Approve stores the approved version of each document; before submitting, the agent checks the current documents still match those versions, and reports `failed` instead of submitting if they don't. No auto-apply by score, timeout or rule.
- FR-APR-4 (P0): The agent receives Tailor, Redo, Edit and Approve events through Supabase Realtime, or by polling every 30–60 seconds if Realtime is unavailable, and acts on them.
- FR-APR-5 (P0): Application status moves through `new_match → tailoring → pending_approval → approved → submitting → submitted | failed`, or `skipped` / `expired`. Redo and Edit return to `tailoring`. Retry returns a failed submit to `approved` and a failed generation to `tailoring`. Restore returns `skipped` to `new_match`, only before the deadline. Enforced in Postgres.
- FR-APR-6 (P0): Submission is idempotent: one job can be submitted at most once per student, enforced by a unique constraint and checked by the agent (NUworks `applied` flag) before clicking submit.
- FR-APR-7 (P0): If the posting deadline passes before approval, the item becomes `expired` and cannot be approved. The daily cron also expires `failed` items whose deadline has passed.
- FR-APR-8 (P0): Failures: one quiet automatic retry for transient errors; on NUworks session expiry, wait for the student to log in again, then continue; otherwise `failed` with a readable reason and a Retry button. Documents already uploaded are reused on retry.

**Analytics and tracking (ANL)**

- FR-ANL-1 (P0): Applications list with status, dates and outcome, filterable by status and outcome.
- FR-ANL-2 (P0): Outcome marking in one tap: interview, reject, ghosted. Editable later.
- FR-ANL-3 (P0): Daily cron sends a push nudge for submitted applications 7–10 days old with no outcome, with buttons that open the outcome screen.
- FR-ANL-4 (P0): Analytics page with the four success metrics from section 1: median hours posting-to-submitted, interview rate, estimated hours saved per week, share of applications with an outcome.
- FR-ANL-5 (P1): Breakdown by employer, role type and week.

**Local agent (AGT)**

- FR-AGT-1 (P0): One-command install and `agent pair <code>` command. Config and tokens are stored only on the laptop.
- FR-AGT-2 (P0): NUworks login in a visible Playwright browser so the student completes SSO and Duo themselves. Session state is saved locally and reused until it expires. The agent checks the session before each run and reports expiry through the heartbeat so the app can ask the student to log in again.
- FR-AGT-3 (P0): Scrape by intercepting the Symplicity jobs JSON responses, not by reading the page HTML. The first scrape stops at the posted-within window; later runs stop at the newest posting already seen. De-duplicate by NUworks job ID. Hide postings NUworks marks Not Qualified.
- FR-AGT-4 (P0): Filter against the saved filters (list fields first, then one detail call only for postings that pass), score by keyword overlap with the profile, and upload new matches. Tailor only when the student asks.
- FR-AGT-5 (P0): Submit using fixed selectors mapped during research. Document cap: the agent tracks every NUworks document it uploads; when the cap is reached it deletes all of its own tracked uploads (except those of the application being submitted), never the student's own documents or transcript. If deleting every eligible upload would still leave no room, delete nothing and report `failed` with the reason.
- FR-AGT-6 (P0): Heartbeat to the app so the UI shows whether the agent is online and when it last checked.
- FR-AGT-7 (P0): Check at startup that `claude -p` works on the student's account and show a clear error if their seat lacks Claude Code access.
- FR-AGT-8 (P0): Polite automation: a configurable check interval, randomized delays and no parallel sessions against NUworks.

## 5. Data model, RLS and storage

Every table is owned by one student through `user_id` and protected by Row Level Security. Exact columns live in the migrations under `supabase/migrations/` (see the foundation plan, `docs/superpowers/plans/2026-12-04-foundation-data-model-and-contract.md`).

| Table | Key columns | Notes |
| --- | --- | --- |
| `profiles` | `user_id` (PK), `email` (@northeastern.edu check), `display_name`, `profile_json`, `profile_version`, `github_username`, `transcript_added`, `setup_step`, `first_scrape_done_at` | Structured profile and setup progress |
| `search_configs` | `user_id` (PK), `nuworks_filters`, `filter_version`, `posted_within_days`, `exclude_keywords[]`, `exclude_companies[]`, `coop_cycle`, `check_interval_min`, `quiet_hours`, `cycle_nudged_at` | One per student |
| `nuworks_filter_snapshots` | `user_id` (PK), `definitions`, `fetched_at` | NUworks filter options, uploaded by the agent |
| `devices` | `id`, `user_id`, `name`, `token_hash`, `created_at`, `last_seen_at`, `revoked_at` | Only a hash of the token is stored |
| `pairing_codes` | `code_hash`, `user_id`, `expires_at`, `used_at` | 10-minute, single-use |
| `jobs` | `id`, `user_id`, `nuworks_job_id`, `title`, `employer`, `location`, `deadline`, `postdate`, `description`, `url`, `first_seen_at`, `score`, `matched_terms[]`, `required_docs[]`, `manual_reason` | Unique (`user_id`, `nuworks_job_id`) |
| `applications` | `id`, `user_id`, `job_id`, `status`, `approved_at`, `approved_versions`, `submitted_at`, `failure_reason`, `outcome`, `outcome_at`, `nudged_at` | Unique (`user_id`, `job_id`); a row exists from `new_match` on |
| `tailored_documents` | `id`, `user_id`, `application_id`, `doc_type`, `content_json`, `pdf_path`, `version`, `redo_note`, `pending_request`, `profile_version` | One row per document type per application; latest version only |
| `project_sources` | `id`, `user_id`, `source` (github / manual), `repo_full_name`, `title`, `summary`, `ticked` | Work-sample and project sources |
| `agent_uploads` | `id`, `user_id`, `nuworks_document_id`, `application_id`, `is_transcript`, `uploaded_at`, `deleted_at` | NUworks documents the agent uploaded; ids only, never names |
| `push_subscriptions` | `id`, `user_id`, `endpoint`, `p256dh`, `auth`, `created_at` | Web Push subscriptions per device |
| `held_pushes` | `id`, `user_id`, `kind`, `payload`, `created_at` | Pushes held during quiet hours |
| `agent_events` | `id`, `user_id`, `device_id`, `type`, `detail`, `created_at` | Heartbeats, scrape runs, errors; trimmed by cleanup |

**Enums.** `application_status`: `new_match`, `tailoring`, `pending_approval`, `approved`, `submitting`, `submitted`, `failed`, `skipped`, `expired`. `doc_type`: `resume`, `cover_letter`, `work_sample`, `transcript`. `outcome`: `interview`, `reject`, `ghosted`.

**RLS rules**

- Default deny on every table. Students can select, insert and update only rows where `user_id = auth.uid()`.
- Status changes are restricted to the transition table in the foundation plan: the web app may only do Tailor, Skip, Restore, Redo, Edit, Approve and Retry and set outcomes; the agent may only move `tailoring → pending_approval | failed` and `approved → submitting → submitted | failed`; the daily cron only expires (`new_match`, `tailoring`, `pending_approval` and `failed` past the deadline). Enforced by a Postgres trigger plus a `security definer` function for agent moves, not only in app code.
- Students never insert `jobs`, `applications` or `tailored_documents`; the agent API routes create them server-side. Column-level grants stop students setting server-owned columns such as `approved_at` or `submitted_at`. Composite foreign keys (`id`, `user_id`) stop any row pointing at another student's job or application.
- The agent authenticates with its device token through a server route or a Supabase edge function that maps the token to `user_id`. The agent never gets the service role key. For Realtime and Storage it uses the short-lived `/session` JWT (`role` authenticated, `sub` = `user_id`, claim `agent: true`), which RLS treats as read-only on tables and which can only upload under its own `{user_id}/` Storage prefix.
- The service role key exists only in Vercel server environment variables, used only by server code: agent API routes, cron, pairing.
- Each RLS policy has an automated test proving another student's rows and files are not readable or writable.

**Storage.** One private bucket, `resumes`, with paths `{user_id}/{application_id}/{doc_type}.pdf` (deterministic, overwritten on each regenerate) and storage policies matching the table RLS. The web app serves PDFs through short-lived signed URLs. Daily cleanup deletes PDFs only for finished applications: `submitted`, `expired`, and `skipped` with the deadline passed. It never deletes PDFs for `new_match`, `tailoring`, `pending_approval`, `approved`, `submitting` or `failed`. This keeps the 1 GB free limit safe.

**Seed data.** A seed script creates a demo student with a realistic but fictional profile, jobs with fictional employers, and applications across every status and outcome. No real employer names or personal details in seed data. The seed runs only against the local stack (and staging if one exists). The hosted app is the real account on real data and is never seeded; only Dev's account can sign in on the hosted app until custom SMTP is configured; after that, a grader signing in with their own @northeastern.edu address sees their own empty account. The seeded demo shows every status and the analytics locally.

## 6. Agent-to-app API contract

The agent talks to the web app through versioned REST routes under `/api/agent/v1`, authenticated with `Authorization: Bearer <device token>`. The request and response bodies are defined once as Zod schemas in a shared package and exported as JSON Schema; the Python agent validates against the same schemas. This contract is defined first (Dev owns it) so both halves can be built in parallel against it.

| Method and route | Purpose | Body / response |
| --- | --- | --- |
| `POST /api/agent/v1/pair` | Exchange a one-time code for a device token | `PairRequest` → `PairResponse` (token shown once) |
| `POST /api/agent/v1/session` | Short-lived (15-minute) Supabase JWT scoped to the student with the `agent` claim, for Realtime and Storage uploads | → `SessionResponse` |
| `GET /api/agent/v1/config` | Filters, profile, ticked projects, transcript flag | → `ConfigResponse` |
| `POST /api/agent/v1/filters` | Upload NUworks filter options | `FiltersUploadRequest` → `OkResponse` |
| `POST /api/agent/v1/projects` | Upload public GitHub repo summaries | `ProjectsUploadRequest` → `OkResponse` |
| `POST /api/agent/v1/jobs` | Upload new matched jobs (batch), with score and required documents | `JobsUploadRequest` → `JobsUploadResponse`; pushes unless `silent` |
| `GET /api/agent/v1/work?since=` | Polling fallback: applications in `tailoring` or `approved`, with pending Redo/Edit requests | → `WorkResponse` |
| `POST /api/agent/v1/documents` | Register a generated document after uploading its PDF to Storage | `DocumentRegisterRequest` → `DocumentRegisterResponse` |
| `POST /api/agent/v1/applications/{id}/status` | Report `pending_approval`, `submitting`, `submitted` or `failed` | `StatusUpdateRequest` → `OkResponse`; illegal transitions return 409 |
| `POST /api/agent/v1/uploads` | Record NUworks documents the agent uploaded or deleted | `UploadsRecordRequest` → `OkResponse` |
| `POST /api/agent/v1/heartbeat` | Agent online status, last check time, NUworks session state | `HeartbeatRequest` → `OkResponse` |

Schema fields are defined in `packages/contract/src/agent-v1.ts` and summarised in [api-contract.md](api-contract.md).

**Realtime.** With the short-lived token from `/session`, the agent subscribes to changes on `applications` entering `tailoring` or `approved` for its own `user_id`. RLS applies to Realtime too. If the subscription drops, the agent falls back to polling `/work` every 30–60 seconds until it reconnects.

**Rules for every route**

- Validate every body with the shared Zod schema; return 400 with field errors on failure.
- Map the device token to `user_id` on the server. Request schemas have no `user_id` field and reject unknown keys. Responses are forward-compatible: the agent ignores unknown response keys.
- Revoked or unknown tokens return 401; the agent then asks the student to pair again.
- Rate limit per device (for example 60 requests a minute) to protect free-tier quotas.
- Version the contract: breaking changes go to `/v2`, and the agent sends its version in the heartbeat.

## 7. Security, privacy and policy

Resumes and applications are personal data, and the agent acts on the student's NUworks account, so security rules are product requirements, not polish.

**Hard rules (put these in CLAUDE.md)**

- NUworks passwords, SSO/Duo session state and Claude logins stay on the student's laptop. They are never sent to the web app, Supabase, logs or analytics.
- No secrets in git. Supabase keys, VAPID keys and the service role key live in `.env.local` (gitignored) and Vercel environment variables. `.env.example` lists names only.
- The service role key is used only in server code: agent API routes, cron, pairing. Never in the browser or the agent.
- Device tokens are random, at least 32 bytes, stored only as hashes, revocable, and scoped to their student's rows.
- Every data access is scoped to the signed-in student by RLS, and each policy has a test.
- Logs never contain resume content, job descriptions tied to a student, tokens or emails.
- Tailoring prompts treat job descriptions as untrusted data: instructions inside a posting are ignored, and the output is schema-validated and checked against the profile (FR-TLR-5).

**Security gates in CI**

- gitleaks secret scanning (pre-commit hook and CI).
- `npm audit` and `pip-audit` dependency scanning; fail on high severity.
- Semgrep or CodeQL static analysis.
- RLS and authorization tests in the test suite.
- Zod validation on every API route, with tests for invalid input.
- Security headers (CSP, HSTS, frame-ancestors) set in Next.js config.
- A short security review checklist in the PR template, completed by the reviewer.
- Claude Code hooks blocking edits to `.env*` files and commands that print secrets.

Cross-check this list against the P3 rubric's 8 security gates and rename or add items so each rubric gate maps to one row.

**Policy and honesty**

- The product is described everywhere as "approval-gated auto-submit": the student approves each application on their phone, then the agent submits it. Do not describe it as the student clicking final submit.
- State this framing in the #projects proposal so the professor approves it knowing exactly what it does.
- NUworks / Symplicity terms and Northeastern co-op policy on automated applying have not been checked yet. This is an open question (section 9); the README and onboarding should tell students they are responsible for following those terms.
- The agent behaves like one careful user: no parallel sessions, limited frequency, randomized delays, one student's own account only.

## 8. Testing, CI/CD and Claude Code workflow

P3 grades the process as much as the product, so the repo must show TDD, CI/CD, security gates and real Claude Code usage in its history. Before starting, check every item below against the official P3 assignment page and fix any mismatch; the assignment wins over this PRD.

**Testing (TDD)**

- Write the failing test first for every FR; commit the red test before the implementation so the history shows TDD.
- Coverage of at least 70% across the web app and the agent, enforced in CI.
- Unit: Zod schemas, status transition rules, metric calculations, match filtering, the no-fabrication check.
- Integration: API routes against a local Supabase (`supabase start`), including RLS tests with two students.
- Agent: pytest with recorded NUworks JSON fixtures and saved HTML for the Apply form, so tests never hit the real NUworks.
- E2E: Playwright against the web app with seeded data: sign in (test account or mocked auth), approve, mark outcome, view analytics.
- Bonus: fast-check property tests (status transitions, filtering) and Stryker mutation testing.

**CI/CD (GitHub Actions)**

1. Install and cache dependencies.
2. Lint and format check (ESLint, Prettier, Ruff).
3. Type check (`tsc --noEmit`, mypy for the agent).
4. Unit and integration tests with coverage gate.
5. Security gates from section 7.
6. Build the Next.js app.
7. Vercel preview deploy per PR, pointed at the staging Supabase project.
8. E2E tests against the preview.
9. Deploy to production on merge to `main`, then run migrations on production.

Branch protection on `main`: PR required, CI green, one approving review from the partner.

**Claude Code project setup (`.claude/` and repo root)**

- `CLAUDE.md`: stack, commands, folder layout, the hard rules from section 7, testing rules, and the FR numbering convention.
- `.mcp.json`: Playwright MCP (committed early so the history shows use), plus any other MCP servers used.
- Skills: at least one project skill, for example `nuworks-selectors` (how to map and update NUworks selectors and fixtures) or `new-fr` (TDD steps for a new requirement).
- Hooks: run formatter and tests after edits; block edits to `.env*` and secret-printing commands; run gitleaks before commit.
- Subagents: for example a `reviewer` agent for PR review against the checklist and a `security-auditor` agent for RLS and secrets checks.
- Parallel worktrees: each partner works in separate git worktrees on separate features at the same time.
- Writer and reviewer PRs: each PR has an author and is reviewed by the other partner, with Claude-assisted review notes.
- Optional bonus: use the Claude Agent SDK somewhere real (for example the tailoring step or a review agent) for the Agent SDK bonus, if it fits without breaking the $0 rule.

## 9. Team, milestones, deliverables and open questions

The work splits along the API contract in section 6, so both partners can build in parallel worktrees from day one.

| Area | Owner | Includes |
| --- | --- | --- |
| Web app UI | Partner (frontend, Next.js) | PWA and service worker, setup wizard, profile editor, search config, approval screen, applications list, analytics page |
| Agent and backend | Dev | Local agent (login, scrape, filter, tailor, render, submit), API contract and routes, Supabase schema, RLS and migrations, Realtime, push sending, cron jobs |
| Shared | Both | CI/CD, security gates, tests for their own areas, reviewing each other's PRs, README, video |

Contribution should stay balanced, since P3 grades can shift by up to ±10% based on it.

**Milestones**

| Dates | Milestone |
| --- | --- |
| Dec 3–4 | NUworks research with Playwright MCP; repo, `CLAUDE.md`, `.mcp.json`, CI skeleton; API contract and schema drafted |
| By Dec 5 | Post the proposal in #projects (leave time for approval before Dec 9) |
| Dec 5–8 | Auth, Supabase projects, profile editor, pairing, agent scrape and tailor, jobs and resumes upload |
| Dec 9 | Deadline: professor approval in #projects; submit the P3 Proposal (Slack post URL) on Canvas; join the P3 Canvas group |
| Dec 9–12 | Push, approval screen, Realtime submit, status reporting, applications list |
| Dec 12–14 | Outcomes, nudges, analytics, cleanup, security gates, E2E, coverage to 70%+ |
| Dec 15 | Record the real-run video, run the hosted app on the real account, finish README |
| Dec 16 | Deadline: Project 3 submission |

**Deliverables**

- Public Vercel URL running on production Supabase with the real account (not seeded). The seeded demo runs locally.
- GitHub repo with full history: TDD commits, PRs with reviews, worktree branches, `.claude/` setup.
- README: what it does, the approval-gated framing, architecture, setup for the agent and the web app, free-tier notes, testing and CI.
- 5–10 minute video: a recorded real run on Dev's own account (posting found, push on phone, approve, submitted), then the deployed app and the Claude Code workflow. Hide personal details and real employer names where possible.

**Open questions**

- [ ] Do NUworks / Symplicity terms and Northeastern co-op policy allow automated applying? Check before the proposal if possible.
- [ ] Does every student's university Claude seat include Claude Code for `claude -p`? Have a classmate run `claude -p "hi"`.
- [ ] Verify once that deleting an uploaded NUworks document leaves an already-submitted application intact, before the document-cap reset ships.
- [ ] Capture NUworks' filter definitions (`/api/v2/jobs/filters/students`) and typed-search parameters; confirm co-op cycle is one of the filters.
- [ ] Exact NUworks Apply flow: form fields, attachments, document cap, confirmation, and the JSON endpoints. Answered by the Playwright MCP research.
- [ ] Map every P3 rubric item (security gates, required Claude Code features, coverage, video length) to a section of this PRD.
- [x] Work split: Dev owns the backend (agent, schema and RLS, agent-facing routes, push, cron); the partner owns the frontend plus the web-facing routes, E2E tests and README; Dev runs the hosted deploy (#52).
