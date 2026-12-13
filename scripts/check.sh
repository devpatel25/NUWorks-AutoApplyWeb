#!/usr/bin/env bash
# Lint, format check and type check. Exits non-zero on any failure.
set -euo pipefail
cd "$(dirname "$0")/.."
pnpm lint
pnpm typecheck
(cd agent && uv run --group dev ruff format --check . && uv run --group dev ruff check . && uv run --group dev mypy src)
