#!/usr/bin/env bash
# Single entry point: every test suite the repo has. Non-zero on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f agent/pyproject.toml ]; then
  (cd agent && uv run --frozen pytest -q)
fi
if [ -f pnpm-workspace.yaml ] && [ -d packages/contract ] && [ -d node_modules ]; then
  pnpm -r --if-present test
fi
