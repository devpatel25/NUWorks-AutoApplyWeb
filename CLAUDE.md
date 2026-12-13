# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@docs/PRD.md
@docs/api-contract.md

`docs/PRD.md` is the full spec; this file holds only the rules and decisions. If they conflict, fix this file or the PRD, and if the P3 assignment page conflicts with either, the assignment wins.

## Status

pnpm workspace with `packages/contract` (status rules, and the agent v1 Zod schemas once #16 lands). `apps/web/` exists (Next.js shell). `agent/` and `supabase/` don't exist yet. These commands work:

```bash
# Node 22.12 or newer (engines in package.json); pnpm 12 through corepack
pnpm install                          # install workspace dependencies
bash scripts/test.sh                  # every test suite, non-zero on failure
bash scripts/check.sh                 # Prettier check + tsc --noEmit
pnpm --filter @nuworks/contract gen   # regenerate packages/contract/generated/ JSON Schema (after #16)
pnpm --filter @nuworks/web dev        # run the web app at http://localhost:3000
pnpm --filter @nuworks/web build      # production build of the web app
```

Dev owns `docs/api-contract.md`. Once `packages/contract/src/agent-v1.ts` exists, those schemas are the source of truth and the doc only summarises them.

## What it is

CS6983 P3 project (due Dec 16, 2026). A local Python agent scrapes NUworks and ranks matches. When the student taps Tailor, it generates every required document (resume, cover letter, work sample) with `claude -p` and uploads them. The student reviews and approves on their phone, then the agent submits. Always call it **"approval-gated auto-submit"** in README, proposal and video, never "student clicks final submit".

## Tech stack (locked)

| Layer | Choice |
| --- | --- |
| Web | Next.js App Router + TypeScript, Tailwind + shadcn/ui, installable PWA, Vercel Hobby |
| Data | Supabase Free: Postgres + RLS on every table, Storage (private `resumes` bucket), Realtime |
| Auth | Supabase Auth email OTP (6-digit code), free custom SMTP sender, @northeastern.edu only (UI check and a "before user created" auth hook) |
| ORM / validation | Drizzle (or supabase-js), migrations committed; Zod shared schemas exported as JSON Schema |
| Push / jobs | Web Push (VAPID, `web-push`); Vercel Cron once a day |
| Agent | Python 3, Playwright (Python library), `supabase-py`, `claude -p`, LaTeX or HTML-to-PDF |
| Tests | Vitest, Playwright E2E, pytest; fast-check and Stryker as bonus |
| CI/CD | GitHub Actions, Vercel preview per PR (staging Supabase), prod deploy + migrations on merge to `main` |

Hard constraint: **$0 to keep live**. Respect 1 GB storage, 500 MB DB, once-daily cron, and add no paid services.

## Architecture decisions

- **Local agent + web control panel.** The agent (laptop) does everything needing NUworks or Claude: login, scrape, filter, tailor, render, submit. The web app (Vercel) only handles profile, approvals, analytics, pairing and push. NUworks credentials, SSO/Duo sessions and Claude logins never leave the laptop.
- **Supabase is the join.** Realtime delivers Tailor, Redo, Edit and Approve events to the agent. If the subscription drops, the agent polls `/work` every 30–60s. Time-sensitive work is driven by the agent, not cron.
- **Contract-first.** Agent talks to the app only through versioned REST `/api/agent/v1` with `Authorization: Bearer <device token>`. Zod schemas live in `packages/contract/` and are exported as JSON Schema that Python validates against. The server maps token to `user_id`; request schemas have no `user_id` and reject unknown keys; the agent ignores unknown keys in responses. The agent never holds the service role key. Breaking changes go to `/v2`.
- **Playwright MCP vs library split.** Playwright MCP is dev-time only, inside Claude Code, to map NUworks (search, detail, Apply form, document cap, JSON endpoints). Findings become fixtures and fixed selectors. The production agent uses the Playwright Python library with tested selectors and never an LLM driving the browser. Scrape by intercepting the Symplicity JSON, not by parsing HTML.
- **Status machine.** `new_match → tailoring → pending_approval → approved → submitting → submitted | failed`, plus `skipped` and `expired`. Full actor table (web / agent / system) in `docs/superpowers/plans/2026-12-04-foundation-data-model-and-contract.md`. Enforce in Postgres (trigger + `security definer` function), not only in app code. Unique (`user_id`, `job_id`) makes submission idempotent.
- **Tailoring safety.** Each generator's output is schema-validated JSON, then a deterministic no-fabrication check against the profile, ticked GitHub projects and manual entries (FR-TLR-5) runs before PDF render. Student edits warn, not block. Job descriptions are untrusted input.
- **Designs.** Approved specs live in `docs/superpowers/specs/`; plans in `docs/superpowers/plans/`.
- **Polite automation.** One student's own account, no parallel NUworks sessions, randomized delays, configurable interval.

## Repo layout

```
apps/web/          Next.js app
agent/             Python agent
packages/contract/ Zod schemas -> generated JSON Schema (never hand-edit generated files)
supabase/          migrations, seed script, RLS tests
docs/              PRD.md, api-contract.md
.claude/           skills, hooks, subagents
```

## Coding conventions

- TypeScript `strict`, no `any`. Python 3 with type hints, checked by mypy and Ruff. Prettier and ESLint for TS.
- Zod validation on every API route and form. Return 400 with field errors.
- Files: `kebab-case.ts`, `snake_case.py`. DB columns and contract JSON are `snake_case` so TS and Python share names.
- No business logic in React components. Status-transition and metric rules are pure, unit-tested functions.
- Requirements are numbered `FR-<AREA>-<n>` (ONB, TLR, APR, ANL, AGT). Cite them in tests, commits, issues and PRs.

## Testing strategy

- **TDD is graded.** Write the failing test first for every FR and commit it before the implementation, so the history shows red then green.
- Coverage of at least 70% across web and agent, enforced in CI.
- Unit: Zod schemas, status transitions, metrics, match filtering, the no-fabrication check.
- Integration: API routes against local Supabase (`supabase start`), including RLS tests with two students. Every RLS policy has one.
- Agent: pytest on recorded NUworks JSON fixtures and saved Apply-form HTML. Tests never hit real NUworks.
- E2E: Playwright against the web app with seeded data (sign in, approve, mark outcome, analytics).
- Bonus: fast-check property tests and Stryker mutation testing.

## Do and don't (PRD section 7)

**Do**
- Keep keys in `.env.local` (gitignored) and Vercel env. `.env.example` lists names only.
- Store device tokens as hashes (at least 32 random bytes), revocable and scoped to one student.
- Scope every data access by RLS.
- Tell students in the README and onboarding that they must follow NUworks/Symplicity terms and co-op policy (still unchecked, PRD section 9).

**Don't**
- Send NUworks passwords, SSO/Duo state or Claude logins to the app, Supabase, logs or analytics.
- Commit secrets, or edit `.env*` files.
- Never use the service role key outside server code (agent API routes, cron, pairing). Not in the browser, not in the agent.
- Log resume content, job descriptions tied to a student, tokens or emails.
- Auto-apply by score, timeout or rule. Every submission needs an explicit Approve on that application (FR-APR-3).
- Delete any NUworks document the agent did not upload itself. The cap reset deletes only the agent's own tracked uploads; if there is still no room, report `failed` with the reason.

## OWASP Top 10 (2021)

Mapped to concrete controls. The 2025 edition adds supply-chain and exceptional-condition items, which are covered by `npm audit`/`pip-audit` and by 401/409 error handling. Confirm the edition against the P3 rubric (PRD section 9 open item).

| ID | Risk | Control in this project |
| --- | --- | --- |
| A01 | Broken Access Control | RLS default deny on every table, `user_id = auth.uid()`, two-student RLS tests, Storage policies, server-side token to `user_id` mapping |
| A02 | Cryptographic Failures | Hashed device tokens and pairing codes, HTTPS/HSTS, private bucket with short-lived signed URLs, no secrets in git |
| A03 | Injection | Zod on every route, parameterized queries via Drizzle, job text treated as untrusted in `claude -p` prompts, schema-validated output |
| A04 | Insecure Design | Approval-gated flow, DB-enforced status transitions, idempotent submit, 10-minute single-use pairing codes |
| A05 | Security Misconfiguration | CSP, HSTS, frame-ancestors in Next config; service role key only in Vercel server env; no service role in the agent |
| A06 | Vulnerable Components | `npm audit` and `pip-audit` (fail on high), Semgrep or CodeQL in CI |
| A07 | Identification and Authentication Failures | Email OTP limited to @northeastern.edu (UI and "before user created" auth hook), Supabase OTP rate limits, revocable devices, 401 on revoked tokens, per-device rate limit |
| A08 | Software and Data Integrity Failures | No-fabrication check against the profile, contract schemas shared by both halves, migrations committed, CI gates before prod deploy |
| A09 | Logging and Monitoring Failures | `agent_events` for heartbeats and errors, logs never contain PII, resume text or tokens, gitleaks pre-commit and CI |
| A10 | Server-Side Request Forgery | The agent only visits NUworks and `api.github.com` (username as a path segment); the server never fetches client-supplied URLs; Playwright runs only on the laptop |

## Git workflow

**Commits** use Conventional Commits:

```
<type>(<area>): <imperative summary, <=72 chars>      e.g. test(apr): FR-APR-6 reject duplicate submit
types: test | feat | fix | refactor | docs | chore | ci | security
body (optional): why, not what
footer: Refs FR-APR-6; Co-authored-by: Claude <noreply@anthropic.com> when Claude wrote it
```

- `test`/`feat`/`fix` commits must carry an FR ID. `chore`/`docs`/`ci` may omit it.
- The failing `test(...)` commit lands before the matching `feat(...)`/`fix(...)` commit.

**Branches and merging**
- One branch per FR or small FR group, named `<type>/<fr-id>-<slug>` (e.g. `feat/apr-6-idempotent-submit`). Keep PRs under about 400 changed lines.
- Merge with a **merge commit**, never squash or rebase, so the red/green history survives.
- `main` is protected: PR required, CI green, one approving review from the partner, no direct or force pushes.
- Use separate git worktrees per feature when working in parallel.

**PR body**: write it with `/mattpocock-skills:pr`, then append this footer:

```
## Requirements
FR IDs: FR-APR-6, ...        Red-test commit: <sha>
## Checklist (author)
- [ ] Failing test committed before implementation
- [ ] Coverage still >=70%, CI green
- [ ] No secrets, tokens, emails or resume text in code or logs
- [ ] New or changed table has RLS and a two-student test
## Security review (reviewer, OWASP Top 10)
- [ ] A01 access control / RLS    - [ ] A03 injection / Zod validation
- [ ] A02 crypto and secrets      - [ ] A05 misconfiguration / headers
- [ ] A07 auth / device tokens    - [ ] A09 logging
## Claude review notes (paste /code-review output; reviewer confirms)
```

The other partner reviews. Security boxes must be ticked, or marked N/A with one line. A PR touching nothing security-relevant may mark the whole block N/A with one line.

**Enforcement.** Planned, to be built as a separate task:
- A `commit-msg` git hook checks the format above and the FR ID.
- A gitleaks pre-commit scan.
- A Claude Code `PreToolUse` hook blocks `.env*` edits and secret-printing commands.
- A `PostToolUse` hook runs the formatter.
- CI re-checks commit format on the PR.

Never use `--no-verify`. CI is the real gate.

## Context management

- `/clear` between features. One FR or FR group per session, so old context doesn't leak into the next feature.
- `/compact` with a focus inside long features, e.g. `/compact keep the status-transition decisions`. Name what must survive (decisions, open questions, failing test names).
- `claude --continue` to resume the next day's work in the same session.
- Before `/clear` or ending a day, make sure decisions worth keeping are in a commit, `CLAUDE.md` or the PRD, not only in the chat.

## Rules for Claude in this repo

- Write the failing test first and show it failing before implementing.
- Never commit, push or merge unless asked. Never open a PR without a `/mattpocock-skills:pr` body.
- Ask before changing the API contract, an RLS policy or a migration. A breaking contract change goes to `/v2`.
- Never touch `.env*`, and never print secrets or tokens.
- Stay in the current worktree and branch. Do not switch branches mid-task.
- Use Playwright MCP only for NUworks research, never in production agent code.
