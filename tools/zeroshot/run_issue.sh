#!/usr/bin/env bash
# Run one GitHub issue through the nuworks-issue zeroshot graph (graph.json here).
#
#   tools/zeroshot/run_issue.sh <issue-number> [--validate-only]
#
# Creates a git worktree next to this repo on a CLAUDE.md-style branch
# (<type>/<fr-id>-<slug>, from the first FR ID in the issue, else issue-<n>),
# based on origin/$BASE (default main), and runs zeroshot there. The run ends with
# a PR into $BASE; it never merges. Your own checkout is not touched.
# The runtime config (absolute paths to the gate scripts in this checkout) is
# generated into a temp file outside the repo on every run, never committed.
set -euo pipefail

n="${1:?usage: run_issue.sh <issue-number> [--validate-only]}"
shift
repo="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
base="${BASE:-main}"
type="${TYPE:-feat}"

title="$(gh issue view "$n" --repo devpatel25/NUWorks-AutoApplyWeb --json title --jq .title)"
body="$(gh issue view "$n" --repo devpatel25/NUWorks-AutoApplyWeb --json body --jq .body)"

fr="$(printf '%s\n%s' "$title" "$body" | grep -oE 'FR-[A-Z]{3}-[0-9]+' | head -1 | tr 'A-Z' 'a-z' | sed 's/^fr-//' || true)"
slug="$(printf '%s' "$title" | tr 'A-Z' 'a-z' | sed -E 's/fr-[a-z]{3}-[0-9]+//g; s/[^a-z0-9]+/-/g; s/^-+|-+$//g' | cut -d- -f1-5)"
branch="$type/${fr:-issue-$n}-$slug"

wt="$repo/../$(basename "$repo")-wt/${branch//\//-}"
input="$wt.input.json"

if [ ! -d "$wt" ]; then
  git -C "$repo" fetch --quiet origin "$base"
  git -C "$repo" worktree add --quiet -b "$branch" "$wt" "origin/$base"
fi

python3 - "$input" "$n" "$title" "$body" <<'PY'
import json, sys
path, n, title, body = sys.argv[1:]
task = f"GitHub issue #{n}: {title}\n\n{body}"
json.dump({"task": task, "issueNumber": n, "issueTitle": title}, open(path, "w"))
PY

runtime="$(mktemp "${TMPDIR:-/tmp}/nuworks-issue-runtime.XXXXXX")"
trap 'rm -f "$runtime"' EXIT
python3 "$repo/tools/zeroshot/gen_graph.py" --runtime "$runtime"

echo "issue #$n -> branch $branch"
echo "worktree $wt"
zeroshot run --title "#$n $title" --graph "$repo/tools/zeroshot/graph.json" \
  --runtime-config "$runtime" --input "$input" --cwd "$wt" "$@"
