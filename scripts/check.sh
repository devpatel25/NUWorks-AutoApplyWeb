#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../agent"
uv run --group dev ruff format --check . && uv run --group dev ruff check . && uv run --group dev mypy src
