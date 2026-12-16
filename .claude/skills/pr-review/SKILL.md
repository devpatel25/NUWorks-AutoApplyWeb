---
name: pr-review
description: Review one PR as the second partner or as a writer/reviewer agent, using the CLAUDE.md PR checklist, OWASP boxes, C.L.E.A.R. and the AI-disclosure block. Use when the user says "/pr-review <PR#>" or asks to review or prepare a PR body for review. Never merges.
---

# /pr-review <PR#>

Review a PR against this repo's rules and leave a structured comment. The reviewer agent is never the one that wrote the code. Read-only: do not push, merge or edit the PR branch.

## 1. Gather

1. `gh pr view <PR#> --json title,body,baseRefName,headRefName,files` and `gh pr diff <PR#>` (save the diff under `$CLAUDE_JOB_DIR/tmp`, not `/tmp`).
2. Read `CLAUDE.md` (rules, OWASP table) and the FR IDs in the PR body.

## 2. Check the repo rules

- Red `test(...)` commit lands before the matching `feat/fix(...)` commit; FR ID in `test`/`feat`/`fix` commits; Conventional Commits.
- PR under about 400 changed lines; merge commit (never squash or rebase); body footer present (Requirements, Checklist, Security review, Claude review notes).
- Coverage at least 70%, CI green, no secrets, tokens, emails or resume text in code or logs.
- New or changed table has RLS and a two-student test. Ask before approving contract, RLS or migration changes.
- Security: run the `security-reviewer` subagent on the diff when the PR touches routes, migrations, RLS, auth, the agent or logging, and paste its output.

## 3. Review with C.L.E.A.R.

One short comment per letter, citing `file:line`. The course's meaning of each letter is not in the repo yet.

- **C**: TODO(course definition, asked via advisor)
- **L**: TODO
- **E**: TODO
- **A**: TODO
- **R**: TODO

Until the definitions are filled in, review against the section 2 checks and label the comment sections C, L, E, A, R without guessing what they mean.

## 4. Post

Post one PR comment (`gh pr comment <PR#> --body-file ...`):

```
## Review (C.L.E.A.R.)
C: ...   L: ...   E: ...   A: ...   R: ...   (headings per section 3)
## Must-fix
- path:line: problem. fix.
## Security boxes
A01 [ ] A02 [ ] A03 [ ] A05 [ ] A07 [ ] A09 [ ]   (tick, or N/A with one line)
## AI disclosure
Reviewer: <agent/tool and model>, human review applied: <yes/no, who>
```

When writing a PR body, add the same AI-disclosure block for the author side: `AI-generated: ~<n>%, tool: Claude Code (<model>), human review applied: <who>`.

## Constraints

- Never merge, push to the PR branch, or use `--admin`. Never touch `.env*`.
- Report only real findings with a line reference; no praise filler.
