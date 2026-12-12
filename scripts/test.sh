#!/usr/bin/env bash
# Single entry point for every test suite in the repo. Exits non-zero on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
# pgTAP RLS and constraint tests; needs `supabase start` (Docker).
supabase test db
# ponytail: add `pnpm test` (incl. supabase/tests/auth_domain.test.ts) once the workspace from #15 lands.
