#!/usr/bin/env bash
# Lint, format check, type check; each tool only once the repo has it.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f agent/pyproject.toml ]; then
  (cd agent && uv run --frozen ruff check . && uv run --frozen ruff format --check . && uv run --frozen mypy --strict src)
fi
if [ -f package.json ] && [ -d node_modules ]; then
  pnpm exec prettier --check . && pnpm -r --if-present exec tsc --noEmit
fi
