# HW5: Custom Skill + MCP Integration

CS6983 AI Coding, Dev Patel. Project: NUworks Auto-Apply (P3), approval-gated auto-submit.

| Deliverable | Where |
| --- | --- |
| Custom skill, current (v2) | [`.claude/skills/new-fr/SKILL.md`](../../.claude/skills/new-fr/SKILL.md) |
| Custom skill, v1 snapshot | [`skill-v1.md`](skill-v1.md) (also in git history of the skill file) |
| v1 to v2 changes and the 2 real runs | [Part 1](#part-1-custom-skill-new-fr) below |
| MCP config | [`.mcp.json`](../../.mcp.json) (project scope, added with `claude mcp add`) |
| MCP setup and demo | [`mcp-playwright.md`](mcp-playwright.md) |
| Screenshots and session logs | [`screenshots/`](screenshots/), [`session-log.md`](session-log.md) |
| Retrospective | [`retrospective.md`](retrospective.md) |

## Part 1: Custom skill `/new-fr`

`/new-fr <FR-ID>` builds one numbered requirement from `docs/PRD.md` with strict red-green TDD, on its own worktree branch. P3 grades TDD through git history, and every feature in this repo is an `FR-<AREA>-<n>`, so this is the workflow I repeat most.

### Real task 1 (skill v1): FR-AGT-4 keyword-overlap score

Branch `feat/agt-4-keyword-score`, commits:

- `86c78fd` test(agt): FR-AGT-4 failing tests for keyword-overlap score (red)
- `569fff1` feat(agt): FR-AGT-4 keyword-overlap score with matched terms (green, 4 passed)

Result: `agent/src/nuworks_agent/scoring.py`, a pure function that returns a 0 to 100 score and the matched terms. It handles whole-word matching for terms like `C++` and `Node.js` and stops `Java` matching inside `JavaScript`.

What went wrong with v1 on this run:

1. **No setup map.** `agent/` was empty and v1 said nothing about where Python code and tests live or how to run them. Claude had to invent the layout (`uv`, `src/`, `tests/`).
2. **Red for the wrong reason.** The first red run failed with `ModuleNotFoundError`, not an assertion. That still counts as "failing", but it proves nothing about the behaviour under test.
3. **FR lookup missed the real rules.** v1 said "read any spec that mentions it". The scoring rules live in spec section 5.5, which never writes "FR-AGT-4", so a search by ID finds nothing.
4. **No branch step, no commit consent.** v1 jumped straight to commits. CLAUDE.md requires one branch per FR and says Claude never commits unless asked.
5. **No quality gates.** v1 never ran Ruff or mypy, which CLAUDE.md requires for Python.
6. **No acceptance criteria and no report.** Tests were written straight from a reading of the spec, and the run ended without listing SHAs or open questions.

### v1 to v2: what changed and why

| v2 change | Fixes |
| --- | --- |
| "Where things live" table with source, test and run commands for the agent and the contract package | 1 |
| Red must fail on an assertion. Create a stub that returns a wrong but well-typed value. ImportError is not a valid red | 2 |
| Grep specs **and** `docs/nuworks/` for the FR ID plus 2 to 3 topic words | 3 |
| Branch section: one worktree per FR, ask once before the first commit, never push | 4 |
| Gates after green: `ruff check`, `mypy src` (or `pnpm typecheck && pnpm lint`) | 5 |
| Write acceptance criteria before tests; end with a report (branch, SHAs, test count, gates, open rules) | 6 |
| Description says when **not** to use it (docs-only, contract, RLS, migrations) | Stops the skill firing on work that needs a human decision |

### Real task 2 (skill v2): FR-AGT-3 new postings by job-id diff

Branch `feat/agt-3-new-postings` (stacked on task 1 for the `agent/` package), commits:

- `7ffefe1` test(agt): FR-AGT-3 failing tests for job-id diff of new postings (red: 3 **AssertionError**s, from the stub)
- `84569e0` feat(agt): FR-AGT-3 diff new postings by job id and hide Not Qualified (green: 7 passed, Ruff clean, mypy clean)

What v2 changed in practice:

- The topic-word grep (`postdate`, `newest`, `first scrape`) found `docs/nuworks/architecture.md` C21 and design decision D-X3. They say the spec's "stop at the newest posting already seen" can **miss postings**, because list order within a day is not creation order. So the function diffs by job id instead. v1 would have built the buggy rule from the spec.
- Acceptance criteria came first (unseen ids only, de-dupe across pages, hide Not Qualified), one test each.
- Red failed on assertions (`assert [] == ['a', 'c']`), so the tests proved the behaviour was missing.
- Ruff and mypy ran before the green commit.
- Open rule reported: PRD FR-AGT-3 still says "stop at the newest posting already seen". It should be updated to the id-diff rule (not done here; it is a PRD change for Dev and Kunal to agree on).
