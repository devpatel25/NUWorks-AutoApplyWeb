#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
(cd agent && uv run --group dev pytest -q)
