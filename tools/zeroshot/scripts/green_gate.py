"""Green gate: scripts/test.sh and scripts/check.sh must both pass before any review.

zeroshot script verifier. stdin ignored.
stdout: {output: null, signals: {checks: passed|failed}, diagnostic: {message}}.
"""

import json
import os
import subprocess
import sys


def run(script: str) -> tuple[bool, str]:
    if not os.path.isfile(script):
        return False, f"{script} does not exist."
    r = subprocess.run(["bash", script], capture_output=True, text=True)
    return r.returncode == 0, f"$ bash {script} (exit {r.returncode})\n" + (r.stdout + r.stderr)[-6000:]


def main() -> None:
    json.load(sys.stdin)
    results = [run("scripts/test.sh"), run("scripts/check.sh")]
    ok = all(passed for passed, _ in results)
    message = "" if ok else "\n\n".join(out for passed, out in results if not passed)
    print(json.dumps({"output": None, "signals": {"checks": "passed" if ok else "failed"}, "diagnostic": {"message": message}}))


if __name__ == "__main__":
    main()
