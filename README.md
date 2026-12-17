# NUworks Auto-Apply

**Approval-gated auto-submit for NUworks co-op postings.** A small program on your laptop finds new NUworks postings that match you, writes a tailored resume when you ask for one, and waits. You read the posting and the resume on your phone and tap Approve. Only then does your laptop submit that one application. Nothing is ever sent without your Approve on that exact application.

CS6983 Project 3 (pair project). Spec: [docs/PRD.md](docs/PRD.md). Agent API: [docs/api-contract.md](docs/api-contract.md).

> **Your responsibility.** NUworks / Symplicity terms and Northeastern co-op policy on automated applying have not been checked yet. If you use this tool, you must follow those terms and policies yourself.

## How it works

Two halves, joined by Supabase:

```mermaid
flowchart LR
  Phone["Student phone (PWA)"]
  NU["NUworks (Symplicity)"]
  subgraph Laptop["Student laptop"]
    Agent["Python agent: Playwright + claude -p"]
  end
  subgraph Web["Next.js (hosting: #52)"]
    Pages["Web app screens"]
    API["/api/agent/v1 routes"]
  end
  subgraph SB["Supabase"]
    DB[("Postgres + RLS")]
    Store[("Storage: resumes")]
    Auth["Auth: email code"]
  end
  Agent <-->|"login, scrape, submit"| NU
  Agent -->|"device token"| API
  Agent -->|"PDF upload with /session JWT"| Store
  Phone -->|"review, Tailor, Skip, Approve"| Pages
  Pages --> DB
  Pages --> Auth
  API --> DB
```

The agent never gets the service role key and never submits before the Approve tap. It learns about Tailor and Approve by polling `/work` every 30 to 60 seconds (Realtime is planned, see FR-APR-4). Approve on the review screen is the only way an application reaches `approved`.

- **The agent** runs only on your laptop. It does everything that needs NUworks or Claude. Your NUworks password, SSO/Duo session and Claude login never leave the laptop.
- **The web app** is the control panel: sign-in, profile, feed, review and approve, applications list, pairing the laptop.
- **The agent talks to the app** only through versioned REST routes under `/api/agent/v1`, with a device token you get by pairing. Request and response shapes are Zod schemas in [`packages/contract/`](packages/contract/), exported as JSON Schema so the Python agent checks the same rules.
- **Status rules live in the database.** An application moves `new_match → tailoring → pending_approval → approved → submitting → submitted | failed` (or `skipped` / `expired`). A Postgres trigger refuses any other move, and one job can be submitted at most once per student.

## What works today

| Area                    | Screens and commands                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Sign-in (FR-ONB-1)      | 6-digit email code, `@northeastern.edu` only (checked in the UI and in the database)                                   |
| Setup (FR-ONB-2)        | Setup checklist that remembers your progress, then opens on the feed                                                   |
| Profile (FR-TLR-1)      | Profile editor (contact, education, experience, projects, skills, links), saved to your account                        |
| Pairing (FR-ONB-3)      | `/pair`: 10-minute single-use code, list of paired laptops, Revoke                                                     |
| Feed (FR-APR-2)         | Matches sorted by score, Tailor and Skip, a Skipped tab with Restore                                                   |
| Review (FR-APR-3)       | Posting next to each tailored PDF; Approve is blocked while a document is being redone or after the deadline           |
| Applications (FR-ANL-1) | Every application with its status, dates and failure reason, filterable by status                                      |
| Outcomes (FR-ANL-2)     | Mark a submitted application Interview, Reject or Ghosted in one tap; change it later                                  |
| Analytics (FR-ANL-4)    | `/analytics`: median hours to submit, interview rate, hours saved per week, share with an outcome                      |
| Retry (FR-APR-8)        | Retry on a failed application, back to tailoring or to approved                                                        |
| Filters (FR-ONB-4/6)    | `/filters`: posted within, skipped keywords and companies, check interval, quiet hours, co-op cycle (with a banner)    |
| Projects (FR-TLR-8)     | `/projects`: your GitHub username, which repos count, and your own projects that aren't on GitHub                      |
| Agent                   | `agent pair`, `agent login`, `agent run`, `agent work`, `agent nuworks-check` (see [agent/README.md](agent/README.md)) |

In review: Redo and Edit text on the review screen (#107), the transcript switch (#109), the laptop status banner on the feed (#111), the menu on every screen (#120) and the analytics breakdown by employer, role type and week (#121).

Still to come: push alerts (FR-APR-1), NUworks' own filter options (FR-ONB-4; the agent doesn't fetch them yet), the agent's transcript upload (FR-TLR-9), and the hosted deploy (issue #52).

## Hosted app and demo data

- **Hosted app:** runs Dev's real account and real data, with real email-code sign-in. The laptop agent pairs to it for the real run. The hosted project is never seeded. Custom SMTP is configured, so a grader signing in with their own `@northeastern.edu` address gets a code and sees their own empty account.
- **Seeded demo:** the fictional demo student (a posting and application in every status, plus analytics) exists only on the local stack below.
- Both run the same code from `main`; only the config differs. The agent keeps the two setups apart with `NUWORKS_AGENT_HOME`, one folder per setup ([agent/README.md](agent/README.md)).
- The hosted setup runbook is [docs/hosted-setup.md](docs/hosted-setup.md); the hosted deploy is live and was used for the first real approval-gated submit (12-16).

## Run the web app on your laptop

You need Node 22.12 or newer, [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running) and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started).

```bash
corepack enable          # gives you pnpm 12
pnpm install
supabase start           # local Postgres, Auth, Storage and a local mail inbox
supabase status          # shows the local URL and keys
```

Create `apps/web/.env.local` yourself (it is gitignored; never commit it). The names are below. Take the values from `supabase status`:

| Name                            | What it is                                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Local API URL, `http://127.0.0.1:54321`                                                        |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Publishable (anon) key                                                                         |
| `SUPABASE_URL`                  | Same local API URL, used by server code                                                        |
| `SUPABASE_SERVICE_ROLE_KEY`     | Server only. Needed for pairing and the agent routes. Never put it in the browser or the agent |
| `SUPABASE_JWT_SECRET`           | Local JWT secret, needed for the agent's `/session` route                                      |

Add the fictional demo student, then start the app:

```bash
SEED_TARGET=local SEED_DATABASE_URL=<DB URL from supabase status> pnpm --filter @nuworks/supabase-tests seed
pnpm --filter @nuworks/web dev
```

Open http://localhost:3000 and sign in as `demo.student@northeastern.edu`. The 6-digit code goes to the local inbox at http://127.0.0.1:54324, not to real email. The demo student has 13 fictional postings and an application in every status. Stop with Ctrl+C, then `supabase stop`.

## Run the agent

The agent needs Python 3, [uv](https://docs.astral.sh/uv/), and Claude Code (`claude -p`) working on your own account.

```bash
cd agent
uv sync
uv run playwright install chromium
export NUWORKS_AGENT_SUPABASE_URL=<project URL>        # for `agent work`: public values only,
export NUWORKS_AGENT_SUPABASE_ANON_KEY=<anon key>       # never the service role key
uv run agent pair <code from /pair> --api-url http://localhost:3000
uv run agent login       # finish SSO and Duo in the browser window
uv run agent run --once  # scrape and upload matches
uv run agent work        # tailor when you tap Tailor, submit what you approved
```

Settings, local files and the dry-run check are in [agent/README.md](agent/README.md). The step-by-step demo order is in [docs/demo-runbook.md](docs/demo-runbook.md).

## Tests and CI

| Command                                       | What it runs                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bash scripts/test.sh`                        | Every Vitest suite (contract, web, seed) with a 70% coverage floor, plus agent pytest if `uv` is installed and pgTAP if local Supabase is running |
| `bash scripts/check.sh`                       | Prettier check and type check                                                                                                                     |
| `pnpm --filter @nuworks/web test:e2e`         | Playwright end-to-end tests (sign-in, feed, approve, list) with Supabase mocked                                                                   |
| `cd agent && uv run --group dev pytest --cov` | Agent tests on recorded NUworks JSON and saved HTML; they never touch the real NUworks                                                            |
| `supabase test db`                            | pgTAP tests for tables, RLS (two students) and status rules                                                                                       |

Every pull request runs these GitHub Actions jobs ([ci.yml](.github/workflows/ci.yml)):

- format and type check;
- unit tests with coverage;
- pgTAP and RLS tests against a real local Supabase;
- agent lint (Ruff), type check (mypy), tests with coverage, and `pip-audit`;
- gitleaks secret scan over the whole history and `pnpm audit`;
- CodeQL;
- Playwright end-to-end tests.

We work test first. Each feature's failing test is committed before the code that makes it pass, so the git history shows red, then green. PRs merge with a merge commit (never squash) to keep that history.

## Security

- Row Level Security on every table, default deny, scoped to `user_id = auth.uid()`. Every policy has a test with two students.
- Device tokens and pairing codes are stored only as hashes. Tokens are at least 32 random bytes and can be revoked. Pairing codes last 10 minutes and work once.
- The service role key is used only in server code (pairing and agent routes), never in the browser or the agent.
- Zod validation on every route, which returns 400 with field errors. Unknown keys are rejected, and requests never carry a `user_id`.
- CSP, HSTS and `frame-ancestors` headers are set in the Next.js config.
- Tailored content may only use facts from your profile and chosen projects. A fixed check blocks anything else before a PDF is made, and job descriptions are treated as untrusted text.
- Logs never contain resume text, tokens or emails. No secrets in git: `.env.example` lists names only.

The full OWASP Top 10 mapping is in [CLAUDE.md](CLAUDE.md#owasp-top-10-2021).

## Free to keep running

The whole thing runs on free tiers: Supabase Free (500 MB database, 1 GB storage), Vercel Hobby (non-commercial use only, and cron runs at most once a day, so anything time-sensitive is driven by the agent), and GitHub Actions on a public repo. Tailoring uses each student's own Claude account through `claude -p`, so it costs the project nothing. Free Supabase projects pause after about a week without use; resume them from the dashboard. Storage is the tightest limit, so the planned daily cleanup (not built yet) deletes PDFs only for finished applications (submitted, expired, or skipped past the deadline) to stay under the 1 GB cap.

## How we used Claude Code

- [CLAUDE.md](CLAUDE.md): stack, commands, rules, testing and git workflow.
- [`.mcp.json`](.mcp.json): Playwright MCP, used only while building, to map the NUworks pages. The findings became fixed selectors and recorded fixtures ([docs/nuworks-research.md](docs/nuworks-research.md)).
- [`.claude/skills/new-fr`](.claude/skills/new-fr/): a project skill for the test-first steps of a new requirement.
- [`.claude/settings.json`](.claude/settings.json): blocks reading or editing `.env*` files.
- One git worktree per feature, so both partners built in parallel. Each PR was written by one partner and reviewed by the other, with `/code-review` notes in the PR.

## Repo layout

```text
apps/web/          Next.js web app (screens in src/app, rules in src/lib, tests in test and e2e)
agent/             Python agent for the laptop
packages/contract/ Zod schemas shared by the app and the agent (JSON Schema is generated)
supabase/          migrations, RLS and pgTAP tests, demo seed
docs/              PRD, API contract, NUworks research, designs
scripts/           test and check scripts used locally and in CI
```

## Team

| Who           | Built                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------- |
| Dev Patel     | Agent, database schema and RLS, agent API routes, contract, CI                            |
| Kunal Ghanwat | Web app screens (setup, profile, feed, review, applications, pairing), web routes, README |
