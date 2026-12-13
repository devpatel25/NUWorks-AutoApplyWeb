#!/usr/bin/env bash
# Single entry point for every test suite in the repo. Exits non-zero on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
pnpm test
# pgTAP RLS and constraint tests; need a running local stack (`supabase start`, Docker).
if command -v supabase >/dev/null && supabase status >/dev/null 2>&1; then
  supabase test db
else
  echo "test.sh: local Supabase not running, skipping pgTAP (CI runs it)"
fi
# ponytail: add pytest (agent) here once agent/ exists on main.
