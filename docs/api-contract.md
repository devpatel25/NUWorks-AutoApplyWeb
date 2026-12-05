# Agent API Contract (`/api/agent/v1`)

> Dev owns this file. Source of truth for routes until the Zod schemas in `packages/contract/src/agent-v1.ts` exist; after that the schemas win and this file only summarises them. See PRD section 6 and the foundation plan, Task 3.

Every route takes `Authorization: Bearer <device token>` (except `/pair`). The server maps the token to `user_id`; no request schema has a `user_id` field, and unknown keys are rejected (400). Revoked or unknown tokens return 401. Illegal status transitions return 409. Rate limit about 60 requests a minute per device. Breaking changes go to `/v2`.

| Method and route | Request | Response | Key fields |
| --- | --- | --- | --- |
| `POST /pair` | `PairRequest` | `PairResponse` | `code` (8 chars), `device_name` → `device_id`, `token` (shown once) |
| `POST /session` | — | `SessionResponse` | `access_token`, `expires_at` |
| `GET /config` | — | `ConfigResponse` | `search_config`, `profile`, `profile_version`, `projects[]` (ticked only), `transcript_added` |
| `POST /filters` | `FiltersUploadRequest` | `OkResponse` | `definitions` (object), `fetched_at` |
| `POST /projects` | `ProjectsUploadRequest` | `OkResponse` | `projects[]`: `repo_full_name`, `title`, `description`, `readme_excerpt` (≤ 8000 chars), `languages[]`, `topics[]`, `first_commit_at`, `last_commit_at` |
| `POST /jobs` | `JobsUploadRequest` | `JobsUploadResponse` | `jobs[]`: `nuworks_job_id` (32 hex), `title`, `employer`, `location`, `deadline?`, `postdate`, `description`, `url`, `score` (0–100 int), `matched_terms[]`, `required_docs[]`, `manual_reason?`; `silent` (bool) → `created[]`, `duplicates[]` |
| `GET /work?since=` | — | `WorkResponse` | `applications[]` in `tailoring` or `approved`, each with `documents[]`: `pending_request` (`none` / `redo` / `edit`), `redo_note?`, `content_json?` |
| `POST /documents` | `DocumentRegisterRequest` | `DocumentRegisterResponse` | `application_id`, `doc_type` (not `transcript`), `content_json`, `pdf_path`, `version`, `profile_version` → `document_id` |
| `POST /applications/{id}/status` | `StatusUpdateRequest` | `OkResponse` | `status` ∈ `pending_approval`, `submitting`, `submitted`, `failed`; `failure_reason` required when `failed` |
| `POST /uploads` | `UploadsRecordRequest` | `OkResponse` | `uploads[]`: `nuworks_document_id`, `application_id?`, `is_transcript`; `deleted_ids[]` |
| `POST /heartbeat` | `HeartbeatRequest` | `OkResponse` | `last_scrape_at`, `version`, `nuworks_session` (`ok` / `expired`) |

**Realtime.** With the token from `/session`, the agent subscribes to its student's `applications` rows entering `tailoring` or `approved`. If the subscription drops, it polls `/work` every 30–60 seconds until it reconnects.

**Enums.** `DocType`: `resume`, `cover_letter`, `work_sample`, `transcript`. Application statuses and the transition table: foundation plan, Global Constraints.
