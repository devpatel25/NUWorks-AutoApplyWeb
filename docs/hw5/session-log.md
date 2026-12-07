# Annotated session log (Claude Code, Dec 7, 2026)

Condensed from the Claude Code session that did HW5. Commands and outputs are copied from the run. `>` lines are my notes.

## 1. Context

- Claude read the HW5 brief from my Notion Vault (Memories page "HW5: Custom Skill + MCP Integration"), plus `CLAUDE.md`, the PRD and the HW4 handoff.
- Repo state: `.claude/` had only `settings.json`; no skills and no `.mcp.json`.

> I picked `/new-fr` (TDD per FR) for the skill and Playwright MCP for the server, since both are already part of the P3 plan in the PRD.

## 2. Skill v1 on FR-AGT-4

```text
$ git worktree add -b feat/agt-4-keyword-score ../NUWorks-AutoApplyWeb-wt/feat-agt-4-keyword-score docs/expand-claude-md
$ cd agent && uv run --group dev pytest -q
E   ModuleNotFoundError: No module named 'nuworks_agent.scoring'
ERROR tests/test_scoring.py
1 error in 0.03s
$ git commit -m "test(agt): FR-AGT-4 failing tests for keyword-overlap score"   -> 86c78fd
$ uv run --group dev pytest -q
4 passed in 0.01s
$ git commit -m "feat(agt): FR-AGT-4 keyword-overlap score with matched terms"  -> 569fff1
```

> The red was an import error, not a failed assertion. v1 also gave no layout or run command, and searching by FR ID missed spec section 5.5. These became the v2 changes (see README).

## 3. Skill v2 on FR-AGT-3

```text
$ grep -rn -i "postdate\|stop at\|newest\|first scrape" docs/superpowers/specs docs/nuworks/*.md
docs/nuworks/architecture.md:393: ... "stop at the newest posting already seen" ... A stop-at-newest scan can miss postings | Use id-set diffs ...
```

> The v2 topic-word grep surfaced a known bug in the spec's rule. Acceptance criteria: unseen ids only, de-dupe across pages, hide Not Qualified.

```text
$ uv run --group dev pytest -q
E       AssertionError: assert [] == ['a', 'c']
E       AssertionError: assert [] == ['a', 'b']
E       AssertionError: assert [] == ['b']
3 failed, 4 passed in 0.01s
$ git commit -m "test(agt): FR-AGT-3 failing tests for job-id diff of new postings"     -> 7ffefe1
$ uv run --group dev pytest -q          -> 7 passed in 0.01s
$ uv run --group dev ruff check .       -> All checks passed!
$ uv run --group dev mypy src           -> Success: no issues found in 3 source files
$ git commit -m "feat(agt): FR-AGT-3 diff new postings by job id and hide Not Qualified" -> 84569e0
```

> This time the red was a real one: the stub made every test fail on its assertion.

## 4. Playwright MCP

```text
$ claude mcp add --scope project playwright -- npx @playwright/mcp@latest
Added stdio MCP server playwright with command: npx @playwright/mcp@latest to project config
File modified: .../NUWorks-AutoApplyWeb/.mcp.json
```

```text
browser_navigate  https://northeastern-csm.symplicity.com/students/app/home
  -> redirected to "Students: Sign-in method"; I logged in with SSO + Duo myself
browser_evaluate  GET /api/v2/auth/current-user          -> 200
browser_evaluate  GET /api/v2/jobs/filters/students      -> 200, array of 24
  first pass: every field undefined (guessed keys field/label)
  second pass: printed real keys -> field_key, field_type, field_name, field_type_options
browser_evaluate  el_work_term options -> 6 ("2026 - Fall", ..., "2027 - Spring")
                  postdate options     -> _NULL_ Any time, 30, 7, 1
browser_take_screenshot -> docs/hw5/screenshots/mcp-nuworks-logged-in.png
```

> The PRD's open question is now answered: the co-op cycle is a NUworks filter (`el_work_term`). Details are in `mcp-playwright.md`.
