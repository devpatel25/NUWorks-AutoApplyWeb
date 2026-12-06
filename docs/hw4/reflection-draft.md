# HW4 reflection: DRAFT for Dev to rewrite

> **DRAFT written by Claude as scaffolding.** The reflection is graded as Dev's own work. Rewrite it in your
> own words, keep the evidence that matches your experience, and delete what doesn't. Lines marked
> **[Dev: …]** are gaps that only you can fill. Target length: 1–2 pages.

## 1. How Explore → Plan → Implement → Commit compared to my previous approach

**[Dev: describe how you used to work, e.g. in `nuworks-autoapply` or earlier assignments. Did you prompt
straight for code? Plan in your head? Write tests after?]**

Evidence from this project:

- **Explore caught a design trap before any code existed.** While reading Zod 4's docs and the plan for issue
  #3, Claude noticed that `.refine()` checks don't survive `z.toJSONSchema`. A rule like "`failure_reason` is
  required when `status` is `failed`" would hold in TypeScript and silently vanish for the Python agent, which
  validates against the generated JSON Schema. The plan made it a discriminated union instead, and
  `StatusUpdateRequest.json` now holds a `oneOf` with `required: ["status","failure_reason"]`. Writing code
  first, I would probably have shipped the `.refine()` and found out only when the agent accepted a bad request.
- **Plan mode raised the decisions that were mine to make.** The plan listed six design decisions. One of
  them, how strict `ConfigResponse.profile` should be, went to me as a question, because the profile shape
  belongs to my partner's FR-TLR-1. **[Dev: did it help to approve a plan instead of reviewing a diff?]**
- **The plan also shaped the TDD.** If AC-1 had implemented the full schemas, the AC-2..AC-5 tests would
  never have failed, and the red-green history would be fake. The plan kept AC-1's green step minimal on
  purpose (plain `z.object`, no constraints), so every later AC had a real red: 17, 6, 8 and 2 failing tests.
- **Commit as its own phase.** The history reads like the workflow: 13 commits on PR #16, `test(agt): … AC-n`
  before each `feat(agt): … AC-n`, plus one `refactor`. The red run was shown before each test commit, and
  tests plus typecheck before each feat. **[Dev: compare to your usual commit habits.]**
- **Where it cost more.** Plan mode and per-AC commits are slower for a small change. Fixing the `npm` →
  `pnpm` allowlist (Step C) didn't need a plan. **[Dev: where would you skip the full cycle?]**
- **Contrast: automated build vs. interactive.** Issue #2 (PR #15) was built by an unattended zeroshot run.
  The tests were green, but it committed machine-specific `PATH` lines into `scripts/test.sh` and
  `scripts/check.sh` (`283e179`) to work around a broken corepack pnpm shim. It also left a `node_modules`
  linked to a deleted temp folder, which broke `vitest` the next day. It used one red/green cycle for all
  criteria and had no refactor. Fixing this interactively took `1403381` (PATH removed) and `205361e`
  (refactor). **[Dev: what does this say about when to trust automation vs. driving the workflow yourself?]**

## 2. Which context-management strategies worked best

- **Writing decisions to files before context runs out (best).** The long design session (`5a46cb04`) was
  auto-compacted on Dec 5. Nothing important was lost, because the specs, the foundation plan, CLAUDE.md
  and the GitHub issues were already committed (`84d566a`, `f44434c`). The continued session
  (`efcfa5e6`) picked up from the summary. **[Dev: did the compacted summary miss anything you had to
  re-explain?]**
- **A handoff file plus a fresh session instead of `--continue`.** For HW4, a `HANDOFF.md` described the
  state, steps, branches and the done checklist, and a fresh session started from it. That is
  `/clear`-between-features in practice: the new session didn't carry two days of brainstorming context,
  and the handoff file plus CLAUDE.md made up for what it lacked.
- **CLAUDE.md `@imports` as persistent context.** `@docs/PRD.md` and `@docs/api-contract.md` load into every
  session, so field names and FR IDs never had to be pasted again. Downside: they cost tokens in every
  session. **[Dev: worth it?]**
- **One git worktree per feature.** #14, #15 and #16 each had their own checkout, so Claude never switched
  branches mid-task, and the stacked PRs stayed clean.
- **`/compact` with a focus.** **[Dev: did you ever run a manual `/compact keep …`? If not, say what you
  would have kept.]**

## 3. What I would do differently

**[Dev: your own points.]** Possible ones from the evidence: set up the toolchain (pnpm, corepack) by hand
before an automated run; add CI with a coverage gate before the next feature (the PR #16 checklist still
leaves the coverage box unticked); keep each PR under ~400 changed lines (PR #16 is ~470 without the
generated files).
