---
name: new-fr
description: Implement one numbered P3 requirement (FR-<AREA>-<n>) with strict TDD. Use when the user says "/new-fr FR-AGT-4" or asks to build a specific FR.
---

# /new-fr <FR-ID>

Build one requirement from `docs/PRD.md` test-first.

## Steps

1. Find the FR ID in `docs/PRD.md` section 4 and read it. Read any spec in `docs/superpowers/specs/` that mentions it.
2. Write a failing test that cites the FR ID in its name or docstring.
3. Run the test and show it failing.
4. Commit the test: `test(<area>): <FR-ID> <summary>`.
5. Write the minimum code to make it pass. Run the test and show it passing.
6. Commit: `feat(<area>): <FR-ID> <summary>`.
7. Refactor if needed, keep tests green, commit `refactor(...)`.

## Constraints

- Follow `CLAUDE.md`: TypeScript strict, Python with type hints, snake_case contract fields.
- Do not change the API contract, RLS policies or migrations without asking.
- Never touch `.env*` files.
- Tests never hit real NUworks.
