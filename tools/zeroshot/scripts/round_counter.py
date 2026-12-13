"""Picks the implementer tier for this round: the advisor's tier, or opus after 2 rejected rounds.

zeroshot script verifier. stdin: {tier?, rounds}.
stdout: {output: {rounds}, signals: {tier}, diagnostic: {}}.
"""

import json
import sys

ESCALATE_AFTER = 2  # rejected rounds before switching to opus


def pick(tier: str | None, rounds: int) -> str:
    if rounds >= ESCALATE_AFTER or tier not in ("haiku", "sonnet", "opus"):
        return "opus"
    return tier


def main() -> None:
    inp = json.load(sys.stdin)
    rounds = int(inp.get("rounds") or 0)  # state string, "" on round one
    tier = pick(inp.get("tier"), rounds)
    print(json.dumps({"output": {"rounds": str(rounds + 1)}, "signals": {"tier": tier}, "diagnostic": {}}))


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-check"]:
        assert pick("haiku", 0) == "haiku" and pick("haiku", 1) == "haiku"
        assert pick("haiku", 2) == "opus" and pick("sonnet", 5) == "opus"
        assert pick(None, 0) == "opus" and pick("opus", 0) == "opus"
        print("ok")
    else:
        main()
