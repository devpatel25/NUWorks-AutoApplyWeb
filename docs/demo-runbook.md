# Demo runbook (Dec 15 recording)

Order of operations from a clean `main`, local first. Commands and names only: no secrets, no tokens, no NUworks captures. Sources: `supabase/README.md`, `agent/README.md`, `docs/nuworks-research.md`, the team HANDOFF.

**Hosting flag.** Steps marked **[NEEDS #52]** need the hosted Supabase and Vercel setup (issue #52). Everything else runs on the laptop. Without #52 the whole demo works locally, except phone steps (see Part C).

**Framing for the video.** Say "approval-gated auto-submit": the student approves on the review screen, then the agent submits. Do not say "student clicks final submit".

## Demo scope (decided)

Resume only. `agent work` polls `/work` (no Realtime). No push, no cron, no redo/edit, no GitHub fetch. Real run submits exactly ONE real application.

## Part A. Local stack from clean `main`

| # | Step | Command | Proves | If it fails |
| --- | --- | --- | --- | --- |
| A1 | Clean checkout | `git switch main && git pull --ff-only && pnpm install` | Repo builds from main | Lockfile drift: `pnpm install --frozen-lockfile` shows it; do not hand-edit the lockfile |
| A2 | Start Supabase | `supabase start` | Local Postgres, Auth, Storage, Mailpit up; migrations applied | Docker not running: start it. Shared stack with other worktrees: our local convention (not in the repo) is a `.supabase.lock` file at `NUWorks-AutoApplyWeb-wt/.supabase.lock` while one worktree owns the stack; if it exists, ask its owner first; stale schema: `supabase db reset` (wipes data, re-seed after) |
| A3 | Seed demo student | `SEED_TARGET=local SEED_DATABASE_URL=<local db url from supabase status> pnpm --filter @nuworks/supabase-tests seed` | 13 fictional jobs, one application per status and outcome; demo Auth user exists | Guard refuses: the URL is not local. Rerun is safe (replaces demo rows) |
| A4 | Web env file | create `apps/web/.env.local` (gitignored, never commit) with the **names** below | Web app can reach local Supabase | Missing name: route returns 500 or the app cannot sign in. Values come from `supabase status` |
| A5 | Dev server | `pnpm --filter @nuworks/web dev` (http://localhost:3000) | App serves | Port busy: stop the other server. Type errors: `pnpm --filter @nuworks/web typecheck` |

`apps/web/.env.local` names (values from `supabase status`, never written here). Same names as the repo-root `.env.example` (pinned by `apps/web/test/env-example.test.ts`) and the `process.env.*` reads in `apps/web/src`:

- `NEXT_PUBLIC_SUPABASE_URL` (local API URL)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key)
- `SUPABASE_URL` (same local API URL, server side)
- `SUPABASE_SERVICE_ROLE_KEY` (server only; needed for the `/api/agent/v1` routes and pairing)
- `SUPABASE_JWT_SECRET` (local JWT secret; needed for `POST /session`)

The service role key stays in the web server env. It never goes to the agent shell.

## Part B. Sign in as the demo student

| # | Step | Action | Proves | If it fails |
| --- | --- | --- | --- | --- |
| B1 | Open the app | http://localhost:3000/sign-in | UI domain check page loads | Blank page: dev server log |
| B2 | Request code | Enter `demo.student@northeastern.edu` | FR-ONB-1 sign-in, code goes to local mail | Rate limit (2 emails an hour locally): wait, or `supabase stop && supabase start` then reseed |
| B3 | Read code | Open Mailpit at http://127.0.0.1:54324, message "Your sign-in code" | Real 6-digit OTP flow, no password | No mail: check `supabase status` for Mailpit, rerun the seed (it repairs old demo users) |
| B4 | Enter code | Type the 6 digits | Session established; lands on the feed (13 seeded jobs) | Invalid code: request a new one, use the latest mail only |

Seeded jobs use fictional ids. They are for showing the UI (statuses, analytics). **They cannot be submitted to NUworks.** The real run uses a real posting scraped in C3.

## Part C. Real-run path (submit ONE real application)

Prereqs on the laptop, once (Dev only, before recording):

- `cd agent && uv sync && uv run playwright install chromium`
- `claude -p "hi"` works on your account (FR-AGT-7)
- Env for `agent work` (public values only, never the service role key): `NUWORKS_AGENT_SUPABASE_URL`, `NUWORKS_AGENT_SUPABASE_ANON_KEY`. Locally these are the local API URL and publishable key. The agent accepts `http://` for the Supabase URL only when the host is `localhost` or `127.0.0.1` (`api._origin`, used by `wire.py`), so `http://127.0.0.1:54321` works; any other `http://` host is rejected. Read from code, not run.
- NUworks account has a free document slot: the cap is 20 and the account was at 19–20. Free 2 slots by hand before the run, or the submit reports `failed` with the cap reason.
- Chosen posting: qualified, not already applied, online apply, resume only. Not one of the postings already applied to.

| # | Step | Command / action | Proves | If it fails |
| --- | --- | --- | --- | --- |
| C1 | Pairing code | On the web app open `/pair`, tap to generate a code (single use, 10 minutes) | FR-ONB-3, code shown on screen | No code: check `SUPABASE_SERVICE_ROLE_KEY` is set; code expired: generate a new one |
| C2 | Pair agent | `cd agent && uv run agent pair <code> --api-url http://localhost:3000` | Code exchanged for a device token stored only on the laptop (mode 0600); device shows on `/pair` | 401/expired code: generate a new one. Token never printed; do not paste it anywhere |
| C3 | NUworks login | `uv run agent login`, finish SSO and Duo in the visible browser | FR-AGT-2 session saved locally | Duo timeout: rerun. Session expired later: rerun `agent login`, then `agent work` re-checks the in-flight application |
| C4 | Dry check of the chosen posting | `uv run agent nuworks-check <job_id>` | Local, no app calls: expect `applied: no`, `online apply: yes`, no qualification block, apply modal opens, `documents: n/max` with room | `applied: yes`: pick another posting. Qualification block: pick another. `documents` at the cap: free slots by hand |
| C5 | Scrape and upload matches | `uv run agent run --once` | Real postings reach the app (FR-AGT-3/4); first run is silent | Playwright error ends the run (known gap): rerun after `agent login`. Chosen job missing from the feed: it may be filtered by `search_configs`; loosen exclude keywords |
| C6 | Start the work loop | `uv run agent work` (leave running; polls every 30–60 s) | FR-APR-4 polling path, claude check passes | Missing env name is reported at startup: set it. `claude -p` failure: log in to Claude Code |
| C7 | Tailor | In the app feed, tap **Tailor** on the chosen real posting (not a seeded one: seeded jobs cannot be submitted) | Application moves `new_match → tailoring`; agent generates the resume with `claude -p`, fabrication check, renders PDF, uploads to Storage, registers it (FR-TLR-4/5/6) | Stuck in `tailoring`: check the `agent work` terminal. Fabrication check rejects: not retried by design, tap Retry or fix the profile. Upload 401: the 15-minute session token expired, the agent refreshes it; restart `agent work` |
| C8 | Review | App moves to `pending_approval`; open the review screen and read the posting next to the PDF | FR-APR-2 review before anything is sent | No document shown: check Storage `resumes` bucket and the signed URL; profile incomplete: finish `/profile` |
| C9 | Approve | Tap **Approve** | FR-APR-3 explicit per-application approval; `approved_versions` stored | Button disabled: a document is regenerating, wait. Refused: a pending request exists |
| C10 | Submit | Agent picks up `approved` on its next poll, uploads the PDF to NUworks, checks `applied` is false, posts the application, reports `submitted` | FR-AGT-5 and FR-APR-6; the one real submission | `failed` with a reason: read it in the app. Cap reached: it only deletes its own tracked uploads; if no room, free slots by hand then tap Retry. `documents changed after approval`: the application is `failed`, not re-approvable; tap Retry (`failed → approved`, FR-APR-8). Do not edit or redo documents after Approve. Agent killed mid-submit: restart `agent work`, it checks NUworks first and never resubmits blindly |
| C11 | Confirm | Application shows `submitted` in the app and on NUworks "Applied" list | End to end proven | Mismatch: stop, do not retry; check NUworks before any action |

Record C1 through C11 in one take if possible. If C10 fails on camera, stop and fix before recording; a second real submission to the same posting is blocked by the unique constraint and the NUworks `applied` flag.

## Part D. Show the rest on the deployed app (after C)

| # | Step | Proves | Hosting |
| --- | --- | --- | --- |
| D1 | Deployed URL sign-in with a real @northeastern.edu code | Auth hook, custom SMTP, domain check on the real stack | **[NEEDS #52]** |
| D2 | Phone: open the app as an installed PWA, show feed and approve screen | Mobile-first, "approve from your phone" | **[NEEDS #52]** (a phone cannot reach `localhost`) |
| D3 | Seeded demo data on staging (seed with `SEED_TARGET=staging SEED_STAGING_REF=<project ref> SEED_DATABASE_URL='<owner url>?sslmode=require'`, per `supabase/README.md`) | Applications in every status and outcome, applications list, analytics | **[NEEDS #52]** |
| D4 | Run C1–C2 against the deployed app: `agent pair <code> --api-url <deployed url>` | Pairing across the network, hosted JWT accepted for `/session` (open check: HS256 legacy secret, no `iss` claim) | **[NEEDS #52]** |
| D5 | `.claude/` setup, TDD commit history, CI | Claude Code workflow | none |

## Before pressing record

- `gh pr list` shows no open PR that changes the paths above; `main` CI green.
- Hide personal details and real employer names in frame (video rule). The real posting's employer shows in the feed: crop or pick a posting you are fine showing.
- Seed rerun right before recording so statuses look clean.
- NUworks terms and co-op policy on automated applying are still unchecked (PRD section 9). Say that students must follow them.

## Known gaps that can bite on the day

- Push and Realtime are cut; the agent polls, so Approve to submit can lag up to about 60 s. Cut the wait in the edit.
- `agent run` ends on some Playwright errors instead of retrying.
- Agent work accepts an `http://` Supabase URL only for `localhost` or `127.0.0.1` (`api._origin`); any other `http://` host is refused, so hosted runs need `https://`.
- The first `agent run` scrape can hit the 60 requests/minute per-device limit (issue #110). Workaround: set posted-within to 7 days in `/filters`, then rerun.
- `Preparing documents` is the `/applications` label for the `tailoring` status. It only clears while the laptop agent runs `uv run agent work --once` (or the `agent work` loop).
- The local app port is whatever you start it on; the runbook's `3000` is a default. Use the same port in the `--api-url` of `agent pair`.
- NUworks 21st-upload and delete behaviour are live-untested; keep the account under the cap.
- Seed has no Storage PDFs for seeded documents (rows only), so seeded review screens show no PDF.
