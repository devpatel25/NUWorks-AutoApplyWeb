# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Status

Pre-code. The repo holds only `docs/PRD — NUworks Auto-Apply (P3).md` (source of truth) and an empty `docs/api-contract.md` (to be written first; Dev owns it). `agent/` is an empty placeholder. No build, lint or test commands exist yet; add them here when scaffolding lands. If the P3 assignment page conflicts with the PRD, the assignment wins.

## What it is

CS6983 P3 project (due Dec 16, 2026). Northeastern students apply to NUworks postings fast. A local Python agent scrapes, tailors a resume with `claude -p`, and uploads; the student approves on their phone; the agent then submits. Always describe it as **"approval-gated auto-submit"** (never "student clicks final submit") in README, proposal and video.

## Architecture (two halves joined by Supabase)

- **Local agent** (`agent/`, Python 3, Playwright library, `supabase-py`): NUworks login (visible browser, student does SSO+Duo), scrape by intercepting Symplicity JSON responses (not HTML), filter, tailor, render PDF, submit with fixed selectors. Polite: no parallel sessions, randomized delays, configurable interval.
- **Web app** (Next.js App Router + TS, Tailwind + shadcn/ui, PWA, on Vercel Hobby): auth, profile editor, search config, approval screen, analytics, agent pairing, web push (VAPID). Vercel Cron runs once a day only (nudges, PDF cleanup); anything time-sensitive is driven by the agent.
- **Supabase** (Free): Postgres + RLS on every table, Azure/Microsoft auth limited to @northeastern.edu, private `resumes` bucket (`{user_id}/{resume_id}.pdf`), Realtime for approval events (agent falls back to polling `/approvals` every 30–60s).
- **Agent↔app contract**: versioned REST under `/api/agent/v1`, `Authorization: Bearer <device token>`. Zod schemas in a shared package, exported as JSON Schema, validated by both TS and Python. Server maps token → `user_id`; ignore any client-sent `user_id`. Agent never gets the service role key.
- **Playwright split**: Playwright MCP only at dev time to map NUworks (results become fixtures + deterministic selectors). Production agent never uses an LLM to drive the browser.
- **Application status machine**: `pending_approval → approved | skipped | expired`; agent only does `approved → submitting → submitted | failed`. Enforce in a Postgres function/check, not only app code. Unique (`user_id`, `job_id`) makes submission idempotent.
- Tailoring output is schema-validated JSON, then a deterministic no-fabrication check against the profile (FR-TLR-5) before PDF render.

## Hard rules (from PRD §7)

- NUworks passwords, SSO/Duo session state and Claude logins stay on the laptop. Never sent to the app, Supabase, logs or analytics.
- No secrets in git. Keys live in `.env.local` (gitignored) and Vercel env; `.env.example` has names only. Never edit `.env*`.
- Service role key: server code only (cron, pairing). Never browser or agent.
- Device tokens: ≥32 random bytes, stored hashed, revocable.
- Every RLS policy needs an automated two-student test.
- Logs never contain resume content, job descriptions tied to a student, tokens or emails.
- Job descriptions are untrusted input to tailoring prompts.
- $0 hosting: respect free-tier limits (1 GB storage, 500 MB DB, once-daily cron). No paid services.

## Conventions

- Requirements are numbered `FR-<AREA>-<n>` (ONB, TLR, APR, ANL, AGT); reference them in tests, issues, PRs.
- TDD is graded: commit the failing test before the implementation. Coverage ≥70% enforced in CI.
- Planned tooling: Vitest + Playwright E2E (web), pytest with recorded NUworks fixtures (agent, never hit real NUworks), ESLint/Prettier/Ruff, `tsc --noEmit`/mypy, gitleaks, `npm audit`/`pip-audit`, Semgrep or CodeQL.
- Work in separate git worktrees per feature; PRs are reviewed by the other partner.
- Open questions to respect: NUworks/Symplicity ToS on automation unchecked (README must tell students to follow it); Microsoft tenant consent (fallback: @northeastern.edu magic link).
