#!/usr/bin/env bash
# Lint, format check and type check. Exits non-zero on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
pnpm lint
pnpm typecheck
# ponytail: add ruff and mypy (agent) once agent/ exists on main.
