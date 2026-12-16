#!/usr/bin/env bash
# PreToolUse (Edit|Write|MultiEdit|NotebookEdit): block any edit to .env* files. Exit 2 = block, stderr goes to Claude.
# .env.example is blocked too: CLAUDE.md says never edit .env*, and adding names needs Dev's approval.
# Limit: Bash writes such as `echo > .env` are not covered here (nor by the deny rules).
command -v jq >/dev/null || { echo "Blocked: jq missing, cannot check the path for .env*. Install jq." >&2; exit 2; }
path=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // empty' 2>/dev/null)
case "$(basename -- "$path")" in
  .env*)
    echo "Blocked: $path matches .env*. CLAUDE.md: never edit .env* files. Ask Dev to make the change." >&2
    exit 2
    ;;
esac
exit 0
