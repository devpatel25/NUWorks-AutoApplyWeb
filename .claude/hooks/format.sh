#!/usr/bin/env bash
# PostToolUse (Edit|Write|MultiEdit|NotebookEdit): run Prettier on the edited TS/JS/JSON/MD file. Never fails the turn.
path=$(jq -r '.tool_input.file_path // empty' 2>/dev/null)
case "$path" in
  *.ts|*.tsx|*.js|*.jsx|*.mjs|*.cjs|*.json|*.md)
    [ -f "$path" ] && (cd "$(dirname -- "$path")" && pnpm exec prettier --write --ignore-unknown --log-level warn "$path") >/dev/null 2>&1
    ;;
esac
exit 0
