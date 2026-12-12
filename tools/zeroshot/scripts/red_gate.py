"""Red gate: the new tests must FAIL before any implementation, then get committed.

zeroshot script verifier. stdin: {commitArea, issueTitle, issueNumber, brief}.
stdout: {output: null, signals: {red: failing|not_failing}, diagnostic: {message}}.
Runs with cwd = the run workspace.
"""

import json
import os
import re
import subprocess
import sys

COAUTHOR = "Co-authored-by: Claude <noreply@anthropic.com>"


def emit(red: str, message: str) -> None:
    print(json.dumps({"output": None, "signals": {"red": red}, "diagnostic": {"message": message}}))


def main() -> None:
    inp = json.load(sys.stdin)
    if not os.path.isfile("scripts/test.sh"):
        emit("not_failing", "scripts/test.sh does not exist. Create it as the single test entry point.")
        return

    run = subprocess.run(["bash", "scripts/test.sh"], capture_output=True, text=True)
    tail = (run.stdout + run.stderr)[-6000:]
    if run.returncode == 0:
        emit("not_failing", "Tests pass before implementation, so they do not prove the missing behavior.\n" + tail)
        return

    fr_ids = sorted(set(re.findall(r"FR-[A-Z]{3}-\d+", inp["brief"])))
    subject = f"test({inp['commitArea']}): failing tests for #{inp['issueNumber']} {inp['issueTitle']}"
    subject = subject[:72].rstrip()
    footer = (f"Refs {', '.join(fr_ids)}\n" if fr_ids else "") + COAUTHOR
    subprocess.run(["git", "add", "-A"], check=True)
    subprocess.run(["git", "commit", "-m", subject, "-m", footer], check=True, capture_output=True)
    sha = subprocess.run(["git", "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
    emit("failing", f"Red-test commit {sha}: {subject}\n{tail}")


if __name__ == "__main__":
    main()
