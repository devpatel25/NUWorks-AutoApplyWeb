#!/usr/bin/env bash
# Pipes sample hook JSON into both hook scripts and asserts exit codes. Run: bash .claude/hooks/test-hooks.sh
d=$(cd "$(dirname "$0")" && pwd); fail=0
check() { # name expected script json
  printf '%s' "$4" | "$d/$3" >/dev/null 2>&1; got=$?
  if [ "$got" = "$2" ]; then echo "ok   $1"; else echo "FAIL $1: want exit $2, got $got"; fail=1; fi
}
j() { printf '{"tool_input":{"file_path":"%s"}}' "$1"; }
check "block .env.local"        2 block-env.sh "$(j /r/apps/web/.env.local)"
check "block .env.example"      2 block-env.sh "$(j /r/.env.example)"
check "block .env"              2 block-env.sh "$(j /r/.env)"
check "block notebook .env.ipynb path" 2 block-env.sh '{"tool_input":{"notebook_path":"/r/.env.local"}}'
check "allow notebook a.ipynb"  0 block-env.sh '{"tool_input":{"notebook_path":"/r/a.ipynb"}}'
check "allow src/x.ts"          0 block-env.sh "$(j /r/src/x.ts)"
check "allow environment.ts"    0 block-env.sh "$(j /r/src/environment.ts)"
check "allow empty input"       0 block-env.sh "{}"
check "format missing file"     0 format.sh "$(j /nonexistent/x.ts)"
check "format non-source file"  0 format.sh "$(j /r/a.py)"
check "format empty input"      0 format.sh "{}"
exit $fail
