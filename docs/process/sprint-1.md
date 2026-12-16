# Sprint 1: Foundation (Dec 3 to Dec 9, 2026)

Source: [GitHub Project board 2](https://github.com/users/devpatel25/projects/2), milestone `Foundation` (due Dec 8) and `Release` items, PRD section 9 milestones, merged PR history.

## Planning

**Goal.** Both partners can build in parallel: an approved design, a typed agent contract, a database with RLS and an enforced status machine, a CI skeleton, and the NUworks research that tells us what the agent can do.

**Issues pulled** (milestone `Foundation`, 7 issues; plus Release items):

| Issue | Work |
| --- | --- |
| #1 | Align PRD, CLAUDE.md and contract with approved designs |
| #2 | FR-APR-5 workspace and pure status transition rules |
| #3 | FR-AGT-3 agent v1 contract and JSON Schema export |
| #4 | FR-ONB-1, FR-ONB-4, FR-APR-6 core tables with RLS |
| #5 | FR-APR-5/6/7 database-enforced status machine |
| #6 | FR-ONB-3, FR-AGT-5/6 supporting tables and `resumes` bucket |
| #7 | CI: lint, typecheck, coverage, pgTAP, security gates |
| #12, #13 | Post the P3 proposal in #projects; submit it on Canvas (Release milestone) |

**Definition of done.** Failing test committed before the code (CLAUDE.md), CI green, one approving review from the partner.

**Standups (Kunal, frontend).** Built from Kunal's commits, PRs and reviews; times are Eastern. Days with no repo activity are left out.

| Day | Done | Next | Blockers |
| --- | --- | --- | --- |
| Dec 6 (late) | Reviewed #14 (PRD and contract alignment), #15 (status rules) and #16 (agent contract). | Start the web app shell. | None |
| Dec 7 | Built the web app shell (FR-ONB-2): Next.js, PWA manifest, service worker, security headers. Failing tests first, then fixes for HSTS preload and the portrait lock. Opened #17. | Address review on #17. | None |
| Dec 8 | Matched the CLAUDE.md Node version to `engines` (>=22.12). #17 merged. | Profile editor (FR-TLR-1). | The profile screen needs the contract (#16) and core tables, which are still in review. |

## Retro

**What went well**

- The contract-first split worked. Once the Zod schemas and JSON Schema export existed (#16), the agent and web halves were built in parallel worktrees.
- The status machine lives in Postgres (#31), so the rule is enforced in one place for both halves.
- Research before code: the NUworks Apply flow was mapped with Playwright MCP (#43, merged as #70) before any submit code was written.
- The first TDD feature (#15, status rules) has a red `test(apr)` commit before the green `feat(apr)` commit.

**What went badly**

- **Foundation landed late.** The milestone was due Dec 8, but only #14 and #17 merged by then. The status rules (#15) and contract (#16) were opened Dec 5 and 6 and sat in stacked review until Dec 13. The CI, core tables and status-trigger PRs (#23, #25, #30, #31) were only opened Dec 12 to 13.
- **The zeroshot PATH hack.** The zeroshot run added machine-specific `PATH` lines to `scripts/test.sh` and `scripts/check.sh` (commit `283e179`). They worked on one laptop and would have broken CI and the partner's machine. Removed in `1403381`.
- **The corepack pnpm break.** Corepack's pnpm shim could not run pnpm 12 on this machine, which, as we recall, is what led to the PATH hack (no repo evidence of the cause). Fix: install pnpm globally with npm. The README still says `corepack enable`; that needs a recheck on a clean machine.
- #15 and #16 had no refactor commits that we could find, so their red, green, refactor history was thin for the HW4 rubric. Later features did refactor (FR-TLR-1: `cb4b421`, `8c1ba3c`, `5162c07`).

**Carry to Sprint 2.** Open and merge foundation PRs sooner, check scripts for machine-specific paths in review, keep one PR per FR group.
