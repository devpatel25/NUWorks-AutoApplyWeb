#!/usr/bin/env bash
# Lint, format check and type check. Exits non-zero on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
# ponytail: no linters in the repo yet; #15 adds Prettier and tsc (pnpm lint, pnpm typecheck).
echo "check.sh: nothing to check yet"
