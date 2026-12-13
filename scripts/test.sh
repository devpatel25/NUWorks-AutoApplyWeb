#!/usr/bin/env bash
# Single entry point for every test suite in the repo. Exits non-zero on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
pnpm test
# ponytail: add `supabase test db` (Task 4) and pytest (agent) here once they exist.
