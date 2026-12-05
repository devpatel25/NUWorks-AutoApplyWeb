#!/usr/bin/env bash
# Lint, format check and type check. Exits non-zero on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
pnpm lint
pnpm typecheck
# ponytail: add ESLint (Task 7), ruff and mypy (agent) once they exist.
