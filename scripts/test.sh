#!/usr/bin/env bash
# Single entry point for every test suite in the repo. Exits non-zero on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
# Prefer user tool dirs: nvm's corepack pnpm shim can be broken (pnpm 12 native launcher).
export PATH="${ZEROSHOT_TOOLS:+$ZEROSHOT_TOOLS/bin:}$HOME/.local/bin:$PATH"
pnpm test
# ponytail: add `supabase test db` (Task 4) and pytest (agent) here once they exist.
