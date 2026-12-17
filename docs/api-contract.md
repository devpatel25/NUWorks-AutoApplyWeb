# Agent API Contract (`/api/agent/v1`)

> Dev owns this file. Source of truth for routes until the Zod schemas in `packages/contract/src/agent-v1.ts` exist; after that the schemas win and this file only summarises them. See PRD section 6 and the foundation plan, Task 3.

Every route takes `Authorization: Bearer <device token>` (except `/pair`). The server maps the token to `user_id`; no request schema has a `user_id` field, and request schemas reject unknown keys (400). Response schemas ignore unknown keys, so an older agent still parses a newer server reply. Revoked or unknown tokens return 401. Illegal status transitions return 409. Rate limit about 60 requests a minute per device. Breaking changes go to `/v2`.

| Method and route | Request | Response | Key fields |
| --- | --- | --- | --- |
| `POST /pair` | `PairRequest` | `PairResponse` | `code` (8 chars), `device_name` (not blank) → `device_id`, `token` (shown once), `supabase_url` (https origin: host only, no port, userinfo or path), `supabase_anon_key` (public values from `NEXT_PUBLIC_*`) |
| `POST /session` | — | `SessionResponse` | `access_token` (agent JWT, below), `expires_at` |
| `GET /config` | — | `ConfigResponse` | `search_config` (`quiet_hours` `start`/`end` are `00:00`–`23:59`), `profile`, `profile_version`, `projects[]` (ticked only), `transcript_added` |
| `POST /filters` | `FiltersUploadRequest` | `OkResponse` | `definitions` (object), `fetched_at` |
| `POST /projects` | `ProjectsUploadRequest` | `OkResponse` | `projects[]` (≤ 100): `repo_full_name`, `title` (not blank), `description`, `readme_excerpt` (≤ 8000 chars), `languages[]`, `topics[]`, `first_commit_at`, `last_commit_at` |
| `POST /jobs` | `JobsUploadRequest` | `JobsUploadResponse` | `jobs[]` (≤ 5): `nuworks_job_id` (32 hex), `title` (not blank), `employer`, `location`, `deadline?` (or null), `postdate`, `description` (≤ 50,000 chars), `url`, `score` (0–100 int), `matched_terms[]`, `required_docs[]` (no duplicates), `manual_reason?` (or null); `silent` (bool) → `created[]` (new application ids), `duplicates[]` (`nuworks_job_id`s already uploaded; the agent skips them, FR-AGT-3) |
| `GET /work?since=` | — | `WorkResponse` | `login_requested_at` (datetime or null: when the student asked for a NUworks login, FR-AGT-2; a heartbeat with `nuworks_session` `ok` clears it; the agent opens the visible login only for a value newer than the last one it handled), `applications[]` in `tailoring` or `approved`, each with `approved_versions` (`{doc_type: version}`, never `transcript`; always sent, `null` until Approve) and `documents[]` (never `transcript`): `pending_request` (`none` / `redo` / `edit`), `redo_note?`, `content_json?` |
| `POST /documents` | `DocumentRegisterRequest` | `DocumentRegisterResponse` | `application_id`, `doc_type` (not `transcript`), `content_json` (≤ 100 KB as UTF-8 JSON), `pdf_path` (`{user_id}/{application_id}/{doc_type}.pdf`), `version`, `profile_version` → `document_id` |
| `POST /applications/{id}/status` | `StatusUpdateRequest` | `OkResponse` | `status` ∈ `pending_approval`, `submitting`, `submitted`, `failed`; `failure_reason` required and non-empty when `failed`, otherwise absent or `null` |
| `POST /uploads` | `UploadsRecordRequest` | `OkResponse` | `uploads[]`: `nuworks_document_id`, `application_id?` (or null), `is_transcript`; `deleted_ids[]` (`nuworks_document_id`s the agent deleted from NUworks) |
| `POST /heartbeat` | `HeartbeatRequest` | `OkResponse` | `last_scrape_at`, `version`, `nuworks_session` (`ok` / `expired`) |

**Field rules.**

- Job `title`, `employer`, `location` and `description` are plain text: the agent strips HTML before upload. A tag is rejected: `<` followed by `/`, `!` or `?`, or by an HTML element name (any case; every WHATWG element plus obsolete ones such as `font` and `marquee`, list in `agent-v1.ts`) and then HTML whitespace (tab, LF, FF, CR or space; other Unicode spaces such as U+00A0 do not count), `/` or `>`. Other `<` is fine: `List<T>`, `a<b`, `C<5`, `We <3 robots`. Known limitations: custom elements (`<my-el>`) pass, and an element name used as text, such as `Foo<U>`, `Foo<S>` or `a<b c`, is rejected.
- Job `url` is `https://northeastern-csm.symplicity.com/` followed by a path, with an optional query and fragment (RFC 3986 characters; a bare host, `?x` or `#x` with no path is a 400), ≤ 2048 chars. Other hosts, userinfo and ports are rejected.
- Free-text strings reject NUL (`\u0000`); Postgres `text` and `jsonb` cannot store it.
- Lengths count Unicode code points, as Python's `len` and JSON Schema do.
- Batch size: at most 5 jobs. With every field at its cap and every character an emoji, Python's default `json.dumps` (`ensure_ascii=True`, also what `requests` sends) writes 12 bytes per character, so 5 jobs are about 3.7 MB, under Vercel's 4.5 MB request body limit.

**Server-only rules.** JSON Schema cannot express these, so the generated files under `packages/contract/generated/agent-v1/` do not check them. The server rejects them with 400; the Python agent checks them itself before sending:

- `content_json` is at most 100,000 bytes as UTF-8 JSON.
- No NUL in any key or value of `content_json` or `definitions`, and neither is nested deeper than 64 levels (400, not a crash).
- `pdf_path`'s `application_id` and `doc_type` match the body fields. The route also checks its `user_id` prefix is the token's student.

Exported patterns avoid `\d`, and anchored ones end with `$(?!\n)` instead of `$`, so Python's `re` (used by `jsonschema` and Pydantic) matches exactly what JS does. `packages/contract/test/json-schema-parity.test.ts` checks Zod and the exported JSON Schema agree.

**Closed enums in responses.** Response objects ignore unknown keys, but enum values are closed. `WorkResponse` `status` is only `tailoring` or `approved` because `/work` filters to those; a new value is a `/v2` change, so installed agents never have to parse one they don't know.

**Approve and submit.** Approve is refused while any document has `pending_request` other than `none`, and stores the approved version of each document in `approved_versions`. Before submitting, the agent checks the current `documents[].version` values equal `approved_versions` and none is pending; otherwise it reports `failed` ("documents changed after approval") and does not submit. There is no direct `approved → failed` move: the agent reports `submitting`, then `failed` with that reason.

**Agent JWT (`/session`).** A Supabase JWT minted server-side and signed with the project JWT secret: `role` `authenticated`, `sub` = `user_id`, custom claims `agent: true` and `device_id`, valid 15 minutes. RLS lets it read its student's rows (Realtime) but denies every table write and every status change made with it, including `pending_approval → approved` and other web-only moves. In Storage it may insert and update objects only under its own `{user_id}/` prefix in the `resumes` bucket. Status moves go through `POST /applications/{id}/status`.

**Realtime.** With the token from `/session`, the agent subscribes to its student's `applications` rows entering `tailoring` or `approved`. If the subscription drops, it polls `/work` every 30–60 seconds until it reconnects.

**Enums.** `DocType`: `resume`, `cover_letter`, `work_sample`, `transcript`. Application statuses and the transition table: foundation plan, Global Constraints.
