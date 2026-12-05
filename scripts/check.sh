#!/usr/bin/env bash
# Lint, format check and type check. Exits non-zero on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
# Prefer user tool dirs: nvm's corepack pnpm shim can be broken (pnpm 12 native launcher).
export PATH="${ZEROSHOT_TOOLS:+$ZEROSHOT_TOOLS/bin:}$HOME/.local/bin:$PATH"
pnpm lint
pnpm typecheck
# ponytail: add ESLint (Task 7), ruff and mypy (agent) once they exist.
