# Foundation: Data Model, Status Machine and Agent Contract — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the shared base both halves build against: Supabase schema with RLS, the database-enforced application status machine, and the versioned agent contract (Zod → JSON Schema).

**Architecture:** A pnpm workspace with `packages/contract` (Zod schemas, pure status rules, generated JSON Schema) and `supabase/` (SQL migrations, pgTAP tests). Status transitions are enforced in Postgres by a trigger plus a `security definer` function for agent moves; the same rules live in TypeScript as a pure function for the web app and tests. No web routes or agent code here: those are plan 2 (agent) and plan 3 (web app).

**Tech Stack:** pnpm workspaces, TypeScript strict, Zod 4 (`z.toJSONSchema`), Vitest, fast-check, Supabase CLI (`supabase start`, `supabase test db` with pgTAP), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-04-setup-and-job-feed-design.md` and `docs/superpowers/specs/2026-12-04-tailor-to-submit-design.md` (latter wins on status and data), plus `docs/PRD.md` and `CLAUDE.md`.

## Global Constraints

- $0 to run: Supabase Free (500 MB DB, 1 GB storage), Vercel Hobby. No paid services.
- RLS default deny on every table; students touch only rows where `user_id = auth.uid()`. Every policy has a two-student pgTAP test.
- DB columns and contract JSON are `snake_case`. Files `kebab-case.ts`, `snake_case.sql`.
- TypeScript `strict`, no `any`. Generated JSON Schema files are never hand-edited.
- Commits: Conventional Commits with FR IDs (`test(apr): FR-APR-5 ...`); the failing `test(...)` commit lands before its `feat(...)`. Footer `Co-authored-by: Claude <noreply@anthropic.com>`. Never `--no-verify`.
- Branch: `feat/foundation-data-model` off `main`. Do not commit the untracked research files (`docs/nuworks*`, `session-logs/`).
- Never edit `.env*`. Service role key is never used in tests outside `supabase test db`.
- `application_status` values, exactly: `new_match`, `tailoring`, `pending_approval`, `approved`, `submitting`, `submitted`, `failed`, `skipped`, `expired`.
- `doc_type` values: `resume`, `cover_letter`, `work_sample`, `transcript`. `outcome`: `interview`, `reject`, `ghosted`.
- `posted_within_days` ∈ {7, 14, 30, 60}, default 30.

### Transition table (single source of truth for Tasks 2 and 5)

| Actor | From → To | Extra condition |
| --- | --- | --- |
| web | `new_match → tailoring` | job has no `manual_reason` |
| web | `new_match → skipped` | |
| web | `pending_approval → tailoring` | (Redo / Edit) |
| web | `pending_approval → approved` | sets `approved_at = now()` |
| web | `pending_approval → skipped` | |
| web | `failed → approved` | `approved_at` is not null (submit failed) |
| web | `failed → tailoring` | `approved_at` is null (tailoring failed) |
| agent | `tailoring → pending_approval` | |
| agent | `tailoring → failed` | reason required |
| agent | `approved → submitting` | |
| agent | `submitting → submitted` | sets `submitted_at = now()` |
| agent | `submitting → failed` | reason required |
| system | `new_match`, `tailoring`, `pending_approval` `→ expired` | job `deadline < now()` |

*Plan's call, not in the spec:* the `tailoring → failed` row and the split Retry target. Without them a no-fabrication block or a `claude -p` error would leave a job stuck in `tailoring`, and a Retry after a failed generation would submit unapproved documents.

## Review Focus

1. **A web client sending an agent transition** (e.g. `approved → submitted` from the browser) must be rejected by Postgres, not just hidden in the UI. Test in Task 5.
2. **Retry after a failed generation** must not go to `approved`. Test in Tasks 2 and 5.
3. **Approve after the deadline** must fail, and so must expiring a job that is already `approved`. Test in Task 5.
4. **The TS rules and the SQL rules drift apart.** Test in Task 5: a pgTAP test enumerating every row of the table above, and a Vitest test asserting the TS table has exactly those 15 transitions (the system row expands to 3).
5. **A student inserting a row with another student's `user_id`** must be refused on every table, not only on select. Every RLS test in Tasks 4 and 6 includes the insert case.

---

### Task 1: Align the PRD, CLAUDE.md and contract doc with the approved designs

**Files:**
- Modify: `docs/PRD.md` (sections 4, 5, 6), `CLAUDE.md` (Status machine bullet, Don't list), `docs/api-contract.md`
- Add to git: both spec files under `docs/superpowers/specs/`, this plan

- [ ] **Step 1: Edit the PRD** as listed in tailor-to-submit design section 8. FR-AGT-4 means the agent tailors on request. FR-TLR-4/5/6 cover multiple document types, and student edits warn instead of block. FR-TLR-7 becomes P0. FR-AGT-5 allows deleting the agent's own tracked uploads. FR-ONB-1 becomes sign-in with a 6-digit email code (Supabase email OTP, custom SMTP), replacing Microsoft; drop the Microsoft-tenant open question. Section 5 gets the tables from Tasks 4 and 6, and section 6 the routes from Task 3.
- [ ] **Step 2: Edit CLAUDE.md.** Tech stack Auth row and OWASP A07 row: Azure (Microsoft Entra) → Supabase email OTP (6-digit code), @northeastern.edu only. The status-machine bullet becomes the 9-state flow, linking to the transition table above. The rule "Delete a student's NUworks documents silently" becomes "Delete any NUworks document the agent did not upload itself".
- [ ] **Step 3: Write `docs/api-contract.md`** as the route table from Task 3 (method, path, request schema name, response schema name).
- [ ] **Step 4: Commit**

```bash
git add docs/PRD.md CLAUDE.md docs/api-contract.md docs/superpowers/
git commit -m "docs: align PRD, CLAUDE.md and contract with approved designs"
```

### Task 2: Workspace and pure status rules (FR-APR-5)

**Files:**
- Create: `package.json` (workspace root, scripts `test`, `typecheck`, `lint`), `pnpm-workspace.yaml`, `tsconfig.base.json`
- Create: `packages/contract/package.json`, `packages/contract/tsconfig.json`, `packages/contract/src/status.ts`
- Test: `packages/contract/test/status.test.ts`

**Interfaces:**
- Produces:
  - `type ApplicationStatus = 'new_match' | ... | 'expired'` (the 9 values) and `APPLICATION_STATUSES: readonly ApplicationStatus[]`
  - `type Actor = 'web' | 'agent' | 'system'`
  - `TRANSITIONS: readonly { actor: Actor; from: ApplicationStatus; to: ApplicationStatus }[]` (15 entries; the system row expands to 3)
  - `canTransition(actor: Actor, from: ApplicationStatus, to: ApplicationStatus, ctx: { approvedAt: string | null; deadlinePassed: boolean; manualReason: string | null }): boolean`

- [ ] **Step 1: Write the failing tests**

```ts
import { canTransition, TRANSITIONS } from '../src/status';
const ctx = { approvedAt: null, deadlinePassed: false, manualReason: null };

test('FR-APR-5 table has exactly 15 transitions', () => expect(TRANSITIONS).toHaveLength(15));
test('web can Tailor a new match', () => expect(canTransition('web', 'new_match', 'tailoring', ctx)).toBe(true));
test('web cannot Tailor a manual-only job', () =>
  expect(canTransition('web', 'new_match', 'tailoring', { ...ctx, manualReason: 'needs references' })).toBe(false));
test('web cannot mark submitted', () => expect(canTransition('web', 'submitting', 'submitted', ctx)).toBe(false));
test('agent cannot approve', () => expect(canTransition('agent', 'pending_approval', 'approved', ctx)).toBe(false));
test('Retry after submit failure goes to approved', () =>
  expect(canTransition('web', 'failed', 'approved', { ...ctx, approvedAt: '2026-12-10T00:00:00Z' })).toBe(true));
test('Retry after tailoring failure cannot go to approved', () =>
  expect(canTransition('web', 'failed', 'approved', ctx)).toBe(false));
test('Retry after tailoring failure goes to tailoring', () =>
  expect(canTransition('web', 'failed', 'tailoring', ctx)).toBe(true));
test('FR-APR-7 cannot approve past deadline', () =>
  expect(canTransition('web', 'pending_approval', 'approved', { ...ctx, deadlinePassed: true })).toBe(false));
test('system cannot expire an approved job', () => expect(canTransition('system', 'approved', 'expired', ctx)).toBe(false));
test('property: submitted, skipped, expired are terminal', () => {
  // fast-check: for any actor and any `to`, from ∈ {submitted, skipped, expired} → false
});
```

- [ ] **Step 2: Run and see it fail**

Run: `pnpm --filter @nuworks/contract test`
Expected: FAIL, cannot resolve `../src/status`.

- [ ] **Step 3: Commit the red test**

```bash
git add package.json pnpm-workspace.yaml tsconfig.base.json packages/contract
git commit -m "test(apr): FR-APR-5 status transition rules"
```

- [ ] **Step 4: Implement `status.ts`.** `TRANSITIONS` mirrors the Global Constraints table. `canTransition` is a table lookup plus the three ctx conditions. The deadline check applies to every non-system move into `approved`.
- [ ] **Step 5: Run.** `pnpm --filter @nuworks/contract test` should PASS, and `pnpm typecheck` should PASS.
- [ ] **Step 6: Commit** `feat(apr): FR-APR-5 pure status transition rules`

### Task 3: Agent contract schemas and JSON Schema export (FR-AGT-*, FR-ONB-3)

**Files:**
- Create: `packages/contract/src/agent-v1.ts`, `packages/contract/scripts/export-json-schema.ts`
- Generated: `packages/contract/generated/agent-v1/*.json` (committed, never hand-edited)
- Test: `packages/contract/test/agent-v1.test.ts`, `packages/contract/test/generated-up-to-date.test.ts`

**Interfaces:**
- Consumes: `APPLICATION_STATUSES` from Task 2.
- Produces: one exported Zod schema per row below, named exactly as listed, plus `DocType` and `NuworksSessionState = 'ok' | 'expired'`.

| Route (`/api/agent/v1`) | Request schema | Response schema | Key fields |
| --- | --- | --- | --- |
| `POST /pair` | `PairRequest` | `PairResponse` | `code` (8 chars), `device_name` → `device_id`, `token` |
| `POST /session` | — | `SessionResponse` | `access_token`, `expires_at` |
| `GET /config` | — | `ConfigResponse` | `search_config`, `profile`, `profile_version`, `projects[]` (ticked only), `transcript_added` |
| `POST /filters` | `FiltersUploadRequest` | `OkResponse` | `definitions` (object), `fetched_at` |
| `POST /projects` | `ProjectsUploadRequest` | `OkResponse` | `projects[]`: `repo_full_name`, `title`, `description`, `readme_excerpt` (≤ 8000 chars), `languages[]`, `topics[]`, `first_commit_at`, `last_commit_at` |
| `POST /jobs` | `JobsUploadRequest` | `JobsUploadResponse` | `jobs[]`: `nuworks_job_id` (32 hex), `title`, `employer`, `location`, `deadline?`, `postdate`, `description`, `url`, `score` (0–100 int), `matched_terms[]`, `required_docs[]` (`DocType`), `manual_reason?`; `silent` (bool) → `created[]`, `duplicates[]` |
| `GET /work?since=` | — | `WorkResponse` | `applications[]` in `tailoring` or `approved`, each with `documents[]` carrying `pending_request` (`none`/`redo`/`edit`), `redo_note?`, `content_json?` |
| `POST /documents` | `DocumentRegisterRequest` | `DocumentRegisterResponse` | `application_id`, `doc_type` (not `transcript`), `content_json`, `pdf_path`, `version`, `profile_version` → `document_id` |
| `POST /applications/{id}/status` | `StatusUpdateRequest` | `OkResponse` | `status` ∈ agent targets only (`pending_approval`, `submitting`, `submitted`, `failed`), `failure_reason?` (required when `failed`) |
| `POST /uploads` | `UploadsRecordRequest` | `OkResponse` | `uploads[]`: `nuworks_document_id`, `application_id?`, `is_transcript`; `deleted_ids[]` |
| `POST /heartbeat` | `HeartbeatRequest` | `OkResponse` | `last_scrape_at`, `version`, `nuworks_session` |

No request schema has a `user_id` field (server maps token → user). Objects are strict (unknown keys rejected).

- [ ] **Step 1: Write failing tests.** For each request schema, one valid fixture parses and one invalid case fails. Pinned cases:

```ts
test('JobsUploadRequest rejects a non-hex job id', () =>
  expect(JobsUploadRequest.safeParse({ jobs: [{ ...validJob, nuworks_job_id: 'xyz' }], silent: false }).success).toBe(false));
test('JobsUploadRequest rejects score 101', ...);
test('StatusUpdateRequest rejects web-only target approved', ...);
test('StatusUpdateRequest requires failure_reason when failed', ...);
test('no request schema accepts user_id', () => { /* for each request schema, valid fixture + user_id → fails */ });
test('DocumentRegisterRequest rejects doc_type transcript', ...);
```

`generated-up-to-date.test.ts` re-runs the export in memory with `z.toJSONSchema(schema, { target: 'draft-2020-12' })` and deep-equals each file in `generated/agent-v1/`.

- [ ] **Step 2: Run and see it fail** (`pnpm --filter @nuworks/contract test`, missing module).
- [ ] **Step 3: Commit red:** `test(agt): FR-AGT-3 agent v1 contract schemas`
- [ ] **Step 4: Implement `agent-v1.ts`** per the table. `export-json-schema.ts` writes one `<SchemaName>.json` per schema. Add the script `pnpm --filter @nuworks/contract gen`, run it, and commit the output.
- [ ] **Step 5: Run the tests.** All PASS.
- [ ] **Step 6: Commit:** `feat(agt): FR-AGT-3 agent v1 contract and JSON Schema export`

### Task 4: Core tables with RLS (FR-ONB-1, FR-ONB-4, FR-APR-6)

**Files:**
- Create: `supabase/config.toml` (via `supabase init`), `supabase/migrations/20261204000001_core_tables.sql`
- Test: `supabase/tests/core_rls_test.sql`

**Interfaces:**
- Produces: enums `application_status`, `outcome`, `doc_type`, `pending_request` (`none`, `redo`, `edit`). Tables:
  - `profiles(user_id uuid pk → auth.users, email text check (email ilike '%@northeastern.edu'), display_name, profile_json jsonb, profile_version int default 1, github_username text, transcript_added bool default false, setup_step text, first_scrape_done_at timestamptz, updated_at)`
  - `search_configs(user_id pk, nuworks_filters jsonb, filter_version int default 1, posted_within_days int default 30 check in (7,14,30,60), exclude_keywords text[], exclude_companies text[], coop_cycle text, check_interval_min int default 30, quiet_hours jsonb, cycle_nudged_at timestamptz, updated_at)`
  - `jobs(id uuid pk, user_id, nuworks_job_id text check (~ '^[0-9a-f]{32}$'), title, employer, location, deadline timestamptz, postdate timestamptz, description, url, first_seen_at default now(), score int check 0–100, matched_terms text[], required_docs doc_type[], manual_reason text, unique(user_id, nuworks_job_id))`
  - `applications(id, user_id, job_id → jobs, status application_status default 'new_match', approved_at, submitted_at, failure_reason, outcome, outcome_at, nudged_at, updated_at, unique(user_id, job_id))`
  - `tailored_documents(id, user_id, application_id → applications, doc_type check (doc_type <> 'transcript'), content_json jsonb, pdf_path text, version int default 1, redo_note text, pending_request default 'none', profile_version int, updated_at, unique(application_id, doc_type))`
- RLS on all five: select/insert/update where `user_id = auth.uid()`; no delete policy. `applications.status` updates are further restricted in Task 5.

- [ ] **Step 1: Write failing pgTAP** following the Supabase pattern: `begin; select plan(n);`, two `auth.users`, `set local role authenticated; set local request.jwt.claim.sub = ...`, `rollback`. Per table: the owner can insert/select/update; the other student selects nothing (`is_empty`), updates nothing, and gets `42501` inserting with the owner's `user_id`; the owner's row stays intact after a denied write; anon gets `42501`. Plus:

```sql
select throws_ok($$insert into profiles (user_id, email) values ('1111...', 'a@gmail.com')$$, '23514', null, 'FR-ONB-1 non-northeastern email rejected');
select throws_ok($$insert into jobs (...) values (... same nuworks_job_id twice ...)$$, '23505', null, 'FR-AGT-3 duplicate job rejected');
select throws_ok($$insert into applications (...) second row for same job$$, '23505', null, 'FR-APR-6 one application per job');
```

- [ ] **Step 2: Run and see it fail.** `supabase start && supabase test db` should FAIL because the relations don't exist.
- [ ] **Step 3: Commit red:** `test(onb): FR-ONB-1 core tables RLS and constraints`
- [ ] **Step 4: Write the migration** with tables, enums, `enable row level security` and policies.
- [ ] **Step 5: Run.** `supabase db reset && supabase test db` should PASS.
- [ ] **Step 6: Commit:** `feat(onb): FR-ONB-1 core tables with RLS`

### Task 5: Database-enforced status machine (FR-APR-3, FR-APR-5, FR-APR-6, FR-APR-7)

**Files:**
- Create: `supabase/migrations/20261204000002_status_machine.sql`
- Test: `supabase/tests/status_machine_test.sql`

**Interfaces:**
- Consumes: `applications`, `jobs` from Task 4; the transition table.
- Produces:
  - trigger `applications_status_guard` (before update of `status`): if `auth.role() = 'authenticated'`, allow only web rows; otherwise require `current_setting('app.actor', true)` ∈ {`agent`, `system`} and allow only that actor's rows. Sets `approved_at` and `submitted_at`. Rejects with `errcode '23514'` and the message `illegal transition <from> -> <to>`.
  - `agent_set_status(p_user_id uuid, p_application_id uuid, p_to application_status, p_reason text default null) returns void`, `security definer`, sets `app.actor = 'agent'` locally, matches `user_id = p_user_id`; execute granted to `service_role` only.
  - `expire_overdue() returns int` (rows expired), `security definer`, `app.actor = 'system'`, service_role only.

- [ ] **Step 1: Write the failing pgTAP:**
  - One `lives_ok` per allowed transition (15), each as the right actor.
  - `throws_ok(..., '23514')` as `authenticated` for `approved → submitting`, `submitting → submitted` and `pending_approval → submitted` (Review Focus 1).
  - `failed → approved` with null `approved_at` throws, while with `approved_at` set it lives (Review Focus 2).
  - Approve with a past job deadline throws (FR-APR-7). `expire_overdue()` leaves an `approved` row unchanged and expires `pending_approval` (Review Focus 3).
  - `authenticated` cannot `execute agent_set_status` (`42501`).
  - The other student calling `agent_set_status` with the owner's application id and their own user id changes 0 rows.
- [ ] **Step 2: Run and see it fail** (`supabase test db`).
- [ ] **Step 3: Commit red:** `test(apr): FR-APR-5 database-enforced status machine`
- [ ] **Step 4: Write the migration.**
- [ ] **Step 5: Run.** `supabase db reset && supabase test db` and `pnpm test` should both PASS.
- [ ] **Step 6: Commit:** `feat(apr): FR-APR-5 status guard trigger and agent/system functions`

### Task 6: Supporting tables and the resumes bucket (FR-ONB-3, FR-AGT-5, FR-AGT-6, FR-APR-1)

**Files:**
- Create: `supabase/migrations/20261204000003_supporting_tables.sql`
- Test: `supabase/tests/supporting_rls_test.sql`, `supabase/tests/storage_rls_test.sql`

**Interfaces:**
- Produces:
  - `devices(id, user_id, name, token_hash text unique, created_at, last_seen_at, revoked_at)`; `pairing_codes(code_hash text pk, user_id, expires_at, used_at)`. Students can select and update (revoke) their own devices. Pairing codes are written only by the service role and never selectable by students.
  - `push_subscriptions(id, user_id, endpoint unique, p256dh, auth, created_at)`; `held_pushes(id, user_id, kind text, payload jsonb, created_at)`, service role only.
  - `agent_events(id, user_id, device_id, type, detail jsonb, created_at)`, owner select only.
  - `agent_uploads(id, user_id, nuworks_document_id text, application_id null, is_transcript bool default false, uploaded_at, deleted_at, unique(user_id, nuworks_document_id))`, owner select only (agent writes via server routes).
  - `project_sources(id, user_id, source text check in ('github','manual'), repo_full_name text, title, summary jsonb, ticked bool default true, updated_at)`, owner select/insert/update.
  - `nuworks_filter_snapshots(user_id pk, definitions jsonb, fetched_at)`, owner select.
  - Storage bucket `resumes` (private). Object path `{user_id}/{document_id}.pdf`; owner select only via `(storage.foldername(name))[1] = auth.uid()::text`.
- [ ] **Step 1: Write the failing pgTAP:** the same two-student pattern as Task 4 for every table, matching each table's grants above. For the tables where only the server writes, `authenticated` inserts get `42501`. Storage: the other student selects 0 objects from the owner's folder.
- [ ] **Step 2: Run and see it fail.**
- [ ] **Step 3: Commit red:** `test(agt): FR-AGT-5 supporting tables and storage RLS`
- [ ] **Step 4: Write the migration.**
- [ ] **Step 5: Run.** `supabase db reset && supabase test db` should PASS.
- [ ] **Step 6: Commit:** `feat(agt): FR-AGT-5 supporting tables and resumes bucket`

### Task 7: CI for the foundation

**Files:**
- Create: `.github/workflows/ci.yml`, `packages/contract/vitest.config.ts` (coverage threshold 70 on lines, branches, functions)

- [ ] **Step 1: Write the workflow.** Steps: pnpm install with cache, then `pnpm lint`, `pnpm typecheck`, `pnpm test -- --coverage` (fails under 70%), then `supabase/setup-cli` with `supabase start` and `supabase test db`, then `npm audit --audit-level=high`, then gitleaks.
- [ ] **Step 2: Verify locally.** `pnpm lint && pnpm typecheck && pnpm test -- --coverage && supabase test db` all PASS, with coverage ≥ 70%.
- [ ] **Step 3: Commit:** `ci: lint, typecheck, coverage, pgTAP and security gates`

---

**Next plans (not in this one):** plan 2, the agent (pairing CLI, NUworks login and session, scraper and scoring, generators, submit and document cap); plan 3, the web app (auth, setup wizard, feed, review screen, push, analytics). Both consume `packages/contract` and the schema built here.
