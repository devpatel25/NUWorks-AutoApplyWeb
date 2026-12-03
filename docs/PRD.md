# PRD — NUworks Auto-Apply (P3)

Dec 3, 2026 · @Dev Patel

## 1. Overview and goals

NUworks Auto-Apply lets any Northeastern student apply to NUworks postings within hours of them going live. A local agent on the student's laptop scrapes NUworks, tailors a resume with Claude, and waits. The student approves each application from their phone, then the agent submits. This is the CS6983 AI Coding Project 3 (pair project, 200 pts, due Dec 16, 2026). It generalizes Dev's personal `nuworks-autoapply` pipeline into a product another student can set up and use.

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
- A separate public demo mode with mock jobs (the video shows a real run; the deployed app uses seeded data).

## 2. Users, feature areas and flow

The only user role is a Northeastern student with a NUworks account and a university Claude account. P3's "2+ user roles or distinct feature areas" requirement is met with three feature areas: **Tailoring**, **Approvals** and **Analytics**, plus onboarding and settings.

**User stories**

- As a student, I sign in with my Northeastern Microsoft account, and only @northeastern.edu accounts can sign in.
- As a student, I build my structured profile once (education, experience, projects, skills) so every resume is tailored from clean data.
- As a student, I set my job search config (keywords, majors, co-op cycle, locations, exclusions) so the agent only surfaces relevant postings.
- As a student, I install the local agent, pair it with my account, and log in to NUworks once with SSO and Duo.
- As a student, I get a push notification on my phone within minutes of a matching posting, with a tailored resume ready.
- As a student, I review the posting next to the tailored resume and tap Approve or Skip.
- As a student, I see each application move from approved to submitted (or failed, with the reason).
- As a student, I get a nudge about 7–10 days after applying and mark the outcome in one tap: interview, reject or ghosted.
- As a student, I see my speed, interview rate, time saved and tracking coverage on an analytics page.

**End-to-end flow**

1. Student signs in on the web app, completes the profile and search config, and installs the PWA on their phone.
2. Student installs the local agent on their laptop, pairs it with a one-time code from the web app, and logs in to NUworks (SSO + Duo) in the agent's browser. The agent saves the session locally.
3. On its schedule, the agent opens NUworks, reads postings from the intercepted Symplicity JSON, and filters them against the search config.
4. For each new match, the agent tailors a resume from the structured profile with `claude -p`, renders the PDF, and uploads the job and the PDF to the app.
5. The app sends a web push notification to the student's phone.
6. Student opens the approval screen, compares the posting and the tailored resume, and taps Approve or Skip.
7. The agent receives the approval (Supabase Realtime, with polling as a fallback), submits the application on NUworks, and reports submitted or failed.
8. About 7–10 days later the app nudges the student to mark the outcome. Analytics update.

## 3. Architecture and tech stack

The system has two halves joined by Supabase. The **local agent** runs on each student's laptop and does everything that needs NUworks or Claude: scraping, tailoring, submitting. The **web app** on Vercel is the control panel: profile, approvals, analytics, push. NUworks credentials, SSO/Duo sessions and Claude logins never leave the laptop.

| Component | Runs on | Responsibility | Talks to |
| --- | --- | --- | --- |
| Web app (Next.js) | Vercel Hobby | Auth, profile editor, search config, approval screen, analytics, agent pairing, push subscriptions | Supabase (DB, Auth, Storage, Realtime) |
| Supabase | Supabase Free | Postgres + RLS, Microsoft auth, resume PDF storage, realtime approval events | Web app, local agent |
| Local agent (Python) | Student's laptop | NUworks login + scrape, match filtering, tailoring via `claude -p`, PDF render, submit | NUworks (Playwright), Claude Code CLI, Supabase |
| Vercel Cron | Vercel | Daily outcome nudges, old-PDF cleanup | Supabase, Web Push |
| Web Push | Browser push services | Phone alerts for new matches and nudges | Web app service worker |

**Tech stack (locked)**

| Layer | Choice |
| --- | --- |
| Web framework | Next.js (App Router) + TypeScript |
| UI | Tailwind CSS + shadcn/ui; installable PWA with a service worker |
| Database | Supabase Postgres with Row Level Security on every table |
| Auth | Supabase Auth, Azure (Microsoft Entra ID) provider, limited to @northeastern.edu |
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
- Storage is the tightest limit. A daily cleanup job deletes PDFs for skipped jobs and jobs older than a set age.
- Vercel Hobby is non-commercial only, and Hobby cron jobs run at most once a day. Anything time-sensitive is driven by the agent, not cron.
- Tailoring costs nothing to the project: each student's agent uses their own university Claude account through `claude -p`.
- GitHub Actions on a public repo is free. No other paid services.

## 4. Functional requirements

Requirements are numbered so tests, issues and PRs can reference them (for example `FR-APR-3`). P0 must ship by Dec 16; P1 ships if time allows and is labeled beta.

**Onboarding and settings (ONB)**

- FR-ONB-1 (P0): Sign in with Microsoft through Supabase Auth. Reject any account not ending in @northeastern.edu, both in the UI and in a database check.
- FR-ONB-2 (P0): Guided setup wizard: profile, search config, install the PWA and enable push, pair the agent. Progress persists between sessions.
- FR-ONB-3 (P0): Agent pairing. The web app shows a short-lived one-time code (10 minutes, single use). The agent exchanges it for a device token. Students can see and revoke their devices.
- FR-ONB-4 (P0): Search config: keywords, excluded keywords and companies, majors, co-op cycle, locations, remote allowed, schedule (how often the agent checks), quiet hours for push.
- FR-ONB-5 (P1): Delete account, which removes all rows and stored files for that student.

**Tailoring (TLR)**

- FR-TLR-1 (P0): Structured profile editor: contact, education, experience, projects, skills, links. Validated with Zod. This is the only resume source for P0.
- FR-TLR-2 (P1, beta): Upload a PDF resume; parse it into a draft structured profile the student reviews and confirms.
- FR-TLR-3 (P1, beta): Upload LaTeX resume source; parse it into a draft structured profile the student reviews and confirms.
- FR-TLR-4 (P0): The agent tailors a resume per job from the structured profile and the job description with `claude -p`. Output is structured JSON validated against a schema, then rendered to PDF.
- FR-TLR-5 (P0): No fabrication. Tailoring may reorder, select and rephrase content from the profile, but never invent employers, titles, dates, degrees, skills or metrics. A deterministic check compares the output against the profile and blocks anything not traceable to it.
- FR-TLR-6 (P0): Each tailored resume stores a short match summary (which requirements it addresses) and its PDF in Supabase Storage.
- FR-TLR-7 (P1): Student can edit the tailored resume text before approving, and the agent re-renders.

**Approvals (APR)**

- FR-APR-1 (P0): When a tailored resume is ready, the app sends a web push to the student's subscribed devices, respecting quiet hours.
- FR-APR-2 (P0): Approval screen, mobile-first: posting details (title, employer, location, deadline, description) next to the tailored resume preview and match summary. Actions: Approve, Skip.
- FR-APR-3 (P0): Every submission requires an explicit Approve on that specific application. No auto-apply by score, timeout or rule.
- FR-APR-4 (P0): On Approve, the agent receives the event through Supabase Realtime, or by polling every 30–60 seconds if Realtime is unavailable, and submits on NUworks.
- FR-APR-5 (P0): Application status moves through `pending_approval → approved → submitting → submitted | failed`, or `skipped` / `expired`. A failure stores a readable reason and offers retry.
- FR-APR-6 (P0): Submission is idempotent: one job can be submitted at most once per student, enforced by a unique constraint and checked by the agent before clicking submit.
- FR-APR-7 (P0): If the posting deadline passes before approval, the item becomes `expired` and cannot be approved.

**Analytics and tracking (ANL)**

- FR-ANL-1 (P0): Applications list with status, dates and outcome, filterable by status and outcome.
- FR-ANL-2 (P0): Outcome marking in one tap: interview, reject, ghosted. Editable later.
- FR-ANL-3 (P0): Daily cron sends a push nudge for submitted applications 7–10 days old with no outcome, with buttons that open the outcome screen.
- FR-ANL-4 (P0): Analytics page with the four success metrics from section 1: median hours posting-to-submitted, interview rate, estimated hours saved per week, share of applications with an outcome.
- FR-ANL-5 (P1): Breakdown by employer, role type and week.

**Local agent (AGT)**

- FR-AGT-1 (P0): One-command install and `agent pair <code>` command. Config and tokens are stored only on the laptop.
- FR-AGT-2 (P0): NUworks login in a visible Playwright browser so the student completes SSO and Duo themselves. Session state is saved locally and reused until it expires, then the student is asked to log in again.
- FR-AGT-3 (P0): Scrape by intercepting the Symplicity jobs JSON responses, not by reading the page HTML. De-duplicate by NUworks job ID.
- FR-AGT-4 (P0): Filter against the search config, then tailor and upload only new matches.
- FR-AGT-5 (P0): Submit using fixed selectors mapped during research. Respect NUworks limits such as the document cap; if a limit blocks submission, report `failed` with the reason instead of deleting the student's documents silently.
- FR-AGT-6 (P0): Heartbeat to the app so the UI shows whether the agent is online and when it last checked.
- FR-AGT-7 (P0): Check at startup that `claude -p` works on the student's account and show a clear error if their seat lacks Claude Code access.
- FR-AGT-8 (P0): Polite automation: a configurable check interval, randomized delays and no parallel sessions against NUworks.

## 5. Data model, RLS and storage

Every table is owned by one student through `user_id` and protected by Row Level Security. Starting schema (Claude Code may refine names and types, but must keep ownership and RLS on every table):

| Table | Key columns | Notes |
| --- | --- | --- |
| `profiles` | `user_id` (PK, = `auth.users.id`), `email`, `display_name`, `profile_json` (jsonb), `profile_version`, `updated_at` | Structured profile; validated by the shared Zod schema |
| `search_configs` | `user_id` (PK), `keywords[]`, `exclude_keywords[]`, `exclude_companies[]`, `majors[]`, `coop_cycle`, `locations[]`, `remote_ok`, `check_interval_min`, `quiet_hours` | One per student |
| `devices` | `id`, `user_id`, `name`, `token_hash`, `created_at`, `last_seen_at`, `revoked_at` | Paired local agents; only a hash of the token is stored |
| `pairing_codes` | `code_hash`, `user_id`, `expires_at`, `used_at` | 10-minute, single-use |
| `jobs` | `id`, `user_id`, `nuworks_job_id`, `title`, `employer`, `location`, `deadline`, `description`, `url`, `first_seen_at` | Unique (`user_id`, `nuworks_job_id`) |
| `tailored_resumes` | `id`, `user_id`, `job_id`, `resume_json`, `match_summary`, `pdf_path`, `profile_version`, `created_at` | `pdf_path` points to Storage |
| `applications` | `id`, `user_id`, `job_id`, `resume_id`, `status`, `approved_at`, `submitted_at`, `failure_reason`, `outcome`, `outcome_at`, `nudged_at` | Unique (`user_id`, `job_id`); `status` and `outcome` are enums |
| `push_subscriptions` | `id`, `user_id`, `endpoint`, `p256dh`, `auth`, `created_at` | Web Push subscriptions per device |
| `agent_events` | `id`, `user_id`, `device_id`, `type`, `detail`, `created_at` | Heartbeats, scrape runs, errors; trimmed by cleanup |

**Enums.** `application_status`: `pending_approval`, `approved`, `submitting`, `submitted`, `failed`, `skipped`, `expired`. `outcome`: `interview`, `reject`, `ghosted`.

**RLS rules**

- Default deny on every table. Students can select, insert and update only rows where `user_id = auth.uid()`.
- Status changes are restricted: the web app may only move `pending_approval → approved | skipped` and set outcomes; the agent may only move `approved → submitting → submitted | failed`. Enforce in a Postgres function or check, not only in app code.
- The agent authenticates with its device token through a server route or a Supabase edge function that maps the token to `user_id`. The agent never gets the service role key.
- The service role key exists only in Vercel server environment variables, used by cron and pairing.
- Each RLS policy has an automated test proving another student's rows and files are not readable or writable.

**Storage.** One private bucket, `resumes`, with paths `{user_id}/{resume_id}.pdf` and storage policies matching the table RLS. The web app serves PDFs through short-lived signed URLs. Daily cleanup deletes PDFs for skipped and expired items and for jobs older than a configurable number of days, keeping the 1 GB free limit safe.

**Seed data.** A seed script creates a demo student with a realistic but fictional profile, jobs with fictional employers, and applications across every status and outcome. No real employer names or personal details in seed data. Production stays separate from staging seed data.

## 6. Agent-to-app API contract

The agent talks to the web app through versioned REST routes under `/api/agent/v1`, authenticated with `Authorization: Bearer <device token>`. The request and response bodies are defined once as Zod schemas in a shared package and exported as JSON Schema; the Python agent validates against the same schemas. This contract is defined first (Dev owns it) so both halves can be built in parallel against it.

| Method and route | Purpose | Body / response |
| --- | --- | --- |
| `POST /api/agent/v1/pair` | Exchange a one-time code for a device token | `{code, device_name}` → `{device_id, token}` (token shown once) |
| `POST /api/agent/v1/session` | Get a short-lived Supabase access token scoped to the student, for Realtime and Storage uploads | → `{access_token, expires_at}` |
| `GET /api/agent/v1/config` | Fetch search config and the current profile | → `{search_config, profile, profile_version}` |
| `POST /api/agent/v1/jobs` | Upload new matched jobs (batch) | `{jobs:[…]}` → `{created:[ids], duplicates:[nuworks_job_ids]}` |
| `POST /api/agent/v1/resumes` | Register a tailored resume after uploading its PDF to Storage | `{job_id, resume_json, match_summary, pdf_path, profile_version}` → `{resume_id, application_id}`; triggers push |
| `GET /api/agent/v1/approvals?since=` | Polling fallback: approved applications waiting to submit | → `{applications:[…]}` |
| `POST /api/agent/v1/applications/{id}/status` | Report `submitting`, `submitted` or `failed` | `{status, failure_reason?, submitted_at?}` → `{ok}`; rejects illegal transitions with 409 |
| `POST /api/agent/v1/heartbeat` | Agent online status and last check time | `{last_scrape_at, version}` → `{ok}` |

**Realtime.** With the short-lived token from `/session`, the agent subscribes to changes on `applications` where `status = approved` for its own `user_id`. RLS applies to Realtime too. If the subscription drops, the agent falls back to polling `/approvals` every 30–60 seconds until it reconnects.

**Rules for every route**

- Validate every body with the shared Zod schema; return 400 with field errors on failure.
- Map the device token to `user_id` on the server and ignore any `user_id` sent by the client.
- Revoked or unknown tokens return 401; the agent then asks the student to pair again.
- Rate limit per device (for example 60 requests a minute) to protect free-tier quotas.
- Version the contract: breaking changes go to `/v2`, and the agent sends its version in the heartbeat.

## 7. Security, privacy and policy

Resumes and applications are personal data, and the agent acts on the student's NUworks account, so security rules are product requirements, not polish.

**Hard rules (put these in CLAUDE.md)**

- NUworks passwords, SSO/Duo session state and Claude logins stay on the student's laptop. They are never sent to the web app, Supabase, logs or analytics.
- No secrets in git. Supabase keys, VAPID keys and the service role key live in `.env.local` (gitignored) and Vercel environment variables. `.env.example` lists names only.
- The service role key is used only in server code (cron, pairing). Never in the browser or the agent.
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
| Dec 15 | Record the real-run video, seed the deployed app, finish README |
| Dec 16 | Deadline: Project 3 submission |

**Deliverables**

- Public Vercel URL running on production Supabase with seeded data.
- GitHub repo with full history: TDD commits, PRs with reviews, worktree branches, `.claude/` setup.
- README: what it does, the approval-gated framing, architecture, setup for the agent and the web app, free-tier notes, testing and CI.
- 5–10 minute video: a recorded real run on Dev's own account (posting found, push on phone, approve, submitted), then the deployed app and the Claude Code workflow. Hide personal details and real employer names where possible.

**Open questions**

- [ ] Do NUworks / Symplicity terms and Northeastern co-op policy allow automated applying? Check before the proposal if possible.
- [ ] Does every student's university Claude seat include Claude Code for `claude -p`? Have a classmate run `claude -p "hi"`.
- [ ] Will Northeastern's Microsoft tenant allow sign-in to a third-party app without admin consent? Fallback: Supabase email magic link limited to @northeastern.edu.
- [ ] Exact NUworks Apply flow: form fields, attachments, document cap, confirmation, and the JSON endpoints. Answered by the Playwright MCP research.
- [ ] Map every P3 rubric item (security gates, required Claude Code features, coverage, video length) to a section of this PRD.
- [ ] Confirm the work split with the partner.
