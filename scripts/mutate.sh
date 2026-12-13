#!/usr/bin/env bash
# FR-AGT-3 bonus: mutation-test the scrape stop rule only (scrape() and posted_date()).
# Not part of scripts/test.sh. Needs mutmut (dev group).
set -euo pipefail
cd "$(dirname "$0")/../agent"
uv run --group dev mutmut run \
  'nuworks_agent.scrape.x_scrape__mutmut_*' \
  'nuworks_agent.scrape.x_posted_date__mutmut_*'
uv run --group dev mutmut results
