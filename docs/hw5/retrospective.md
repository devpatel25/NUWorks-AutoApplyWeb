# HW5 Retrospective

Dev Patel, CS6983 AI Coding. Project: NUworks Auto-Apply (P3).

## How the custom skill changed my workflow

Before `/new-fr`, every requirement started with the same long prompt: read the PRD, find the spec, write a failing test, commit it, then implement, and follow the commit format in CLAUDE.md. I wrote that prompt a little differently each time, and Claude followed it a little differently each time. Now the workflow is one command and an FR ID, and the steps are the same on every run.

The tasks that became easier:

- **Starting a requirement.** `/new-fr FR-AGT-3` produced a branch, a list of acceptance criteria, red tests, green code and a report, with no setup prompt from me.
- **Keeping the TDD history honest.** P3 grades red-then-green commits. v2 makes Claude add a stub so the red run fails on an assertion. On task 1 (v1) the "red" was an import error, which would look fine in `git log` but proves nothing. On task 2 the red run showed `assert [] == ['a', 'c']`, which proves the test checks real behaviour.
- **Finding the real rules.** This was the biggest surprise. The spec describes scoring and scraping without naming the FR IDs, so v1 searched by ID and missed them. v2 also greps topic words across the research docs. On task 2 that found a research note saying the spec's "stop at the newest posting already seen" can miss postings. Claude built the safer job-id diff instead and flagged the PRD line that needs changing. Without that step I would have shipped the bug the spec described.
- **Staying inside the repo rules.** The skill repeats the CLAUDE.md limits that matter most for this workflow: one branch per FR, ask before the first commit, never push, and stop on contract, RLS or migration changes. I don't have to remember to say them.

The v1 to v2 iteration also taught me something about writing skills. v1 was the checklist I thought I followed. Running it on a real task showed which steps I do without thinking (pick a folder layout, run the linters, check why a test fails) that Claude can't know unless the skill says so.

## What MCP integration enabled

NUworks has no public API, and our agent depends on the portal's own JSON. Before the Playwright MCP, mapping it meant DevTools, the Network tab, copying responses by hand and removing personal data before anything reached the repo.

With the MCP, Claude opened NUworks in a real browser. I did the SSO and Duo login myself, then Claude called the JSON endpoints from inside the logged-in page. In one short session it answered a PRD open question: the filters endpoint returns 24 definitions, and the co-op cycle is the `el_work_term` filter. It also found a design input I hadn't asked about: NUworks' posted-date filter supports 1, 7 and 30 days but not our 14 and 60, so the agent has to filter those locally. When its first guess at the response shape was wrong, it printed the real shape and fixed its own code. Claude could not do any of this before, because it had no way to see a page behind a university login.

The MCP also keeps a clean split we wanted from the start. It is a research tool inside Claude Code only. Production uses the Playwright Python library with fixed selectors, so no LLM ever clicks Apply on a student's account.

## What I would build next

- **A `nuworks-map` skill** that wraps the MCP research flow: read the research brief's write-risk traps, allow read-only GETs only, shape each response to keys and labels, and save a sanitized fixture plus a findings note. This would turn the demo above into a repeatable step for the remaining open questions (the Apply form, the document cap).
- **Hooks**: a `PreToolUse` hook that blocks `git commit` when the message lacks an FR ID or when a `feat` commit has no earlier `test` commit for the same FR on the branch, and a `PostToolUse` hook that runs Ruff and Prettier after edits. Those would enforce in code what the skill currently only asks for.
- **A reviewer sub-agent** that checks each `/new-fr` branch against the PR checklist in CLAUDE.md (red commit before green, coverage, no secrets, OWASP boxes) before I ask Kunal for review.
- **Keep the PRD in sync.** Update FR-AGT-3 to the job-id diff rule and tick the filter open question, with Kunal's agreement.
