"""Generates graph.json (committed) and the runtime config for the nuworks-issue zeroshot graph.

The PR delivery node and its state types are copied from the installed software-change
template, so they always match the installed zeroshot version.
Run: python3 tools/zeroshot/gen_graph.py                  # rewrite graph.json
     python3 tools/zeroshot/gen_graph.py --runtime FILE   # write the runtime config to FILE
The runtime config holds absolute paths to this checkout's gate scripts, so it is never
committed; run_issue.sh generates it into a temp file on every run.
"""

import copy
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(HERE, "scripts")

S = {"kind": "string"}
NULL = {"kind": "null"}
VERDICT = {"verdict": ["accepted", "rejected"]}
MESSAGE = {"kind": "record", "fields": {"message": {"type": S, "required": True}}}
ERRORS = ["crash", "malformed", "refusal", "timeout"]

ADVISOR = """You prepare one GitHub issue of this repository for implementation. Read the issue text in the
input, CLAUDE.md, docs/PRD.md, docs/api-contract.md, the plan or spec the issue links, and the code
the change will touch. Do not edit files.

Return:
- brief: the FR IDs, the files to create or change, the acceptance criteria as checkable
  statements (each with how it is checked), and the constraints from CLAUDE.md that apply
  (RLS + two-student test for any new table, Zod on every route, no secrets or PII in logs).
- commit_area: the Conventional Commits area (onb, tlr, apr, anl, agt, db, contract, ci, web).
- tier: haiku for mechanical work (config, renames, copying a pattern that already exists here);
  sonnet for normal feature work within one area; opus for anything touching RLS, migrations,
  the status machine, auth, device tokens, the API contract, or more than two areas.
- tier_reason: one sentence.
If the issue needs a change to the API contract, an RLS policy or a migration that the linked plan
does not already specify, set tier to opus and say so in the brief; CLAUDE.md requires approval for
those, so the implementer must follow the plan exactly and not invent such changes."""

TEST_WRITER = """Write the failing tests for the brief, before any implementation exists. Cover every acceptance
criterion and cite its FR ID in the test name or a comment. Unit tests for pure logic; pgTAP RLS
tests with two students for any table; pytest with recorded fixtures for agent code (never real
NUworks). Do not write implementation code.
If scripts/test.sh does not exist, create it: it runs every test suite the repo has, exits non-zero
on any failure, and is the single entry point for tests. Likewise create scripts/check.sh for lint,
format check and type check (each tool only once the repo has it).
If you receive feedback that the tests already pass, they do not prove the missing behavior:
tighten them until they fail for the right reason.
Return the list of test files you wrote."""

IMPLEMENTER = """Implement the brief so the committed failing tests pass. Do not weaken, skip or delete those tests;
add tests only when the brief needs more. Follow CLAUDE.md: TypeScript strict with no any, Python
typed for mypy and Ruff, Zod on every route, RLS on every table, business logic in pure functions,
never touch .env files, never log tokens, emails, resume text or job descriptions. Run
scripts/test.sh and scripts/check.sh yourself before finishing.
When you receive reviewer or check feedback, fix every actionable item, or explain why an item is
wrong with evidence.
If a check fails because a tool on this machine is missing or broken, do not work around it with
machine-specific paths in repo files or by changing anything outside this workspace; report it in
remaining_gaps.
Return:
- title: "feat(<commit_area>): <imperative summary, at most 72 chars>" (or fix/refactor when that fits).
- description: the PR body. Summary section with a small diff sketch or tree of what changed,
  Evidence section with the failing then passing test output, Merge Danger section (door,
  blast radius). Then this footer, filled in:
  ## Requirements
  FR IDs: ...        Red-test commit: <sha of the test commit>
  ## Checklist (author)
  - [ ] Failing test committed before implementation
  - [ ] Coverage still >=70%, CI green
  - [ ] No secrets, tokens, emails or resume text in code or logs
  - [ ] New or changed table has RLS and a two-student test
  ## Security review (reviewer, OWASP Top 10)
  - [ ] A01 access control / RLS    - [ ] A03 injection / Zod validation
  - [ ] A02 crypto and secrets      - [ ] A05 misconfiguration / headers
  - [ ] A07 auth / device tokens    - [ ] A09 logging
  ## Claude review notes (paste /code-review output; reviewer confirms)
  Do not add "Closes #..."; delivery adds it.
- remaining_gaps: anything you could not do or verify."""

CODE_REVIEW = """Review the change in this workspace for correctness. Trace concrete failure scenarios through the
callers of anything changed: wrong status transitions, missing error handling at trust boundaries,
off-by-one, races, wrong types, tests that pass without proving the behavior. Other nodes may run
at the same time; do not edit files. Only report a defect you can back with a file and line or with
command output. Style preferences are advisory.
Return verdict accept or reject, and for reject a list of findings, each with file, line, the
failure scenario and the fix."""

SECURITY_REVIEW = """Check the change in this workspace against the brief and CLAUDE.md. Do not edit files; other nodes
may run at the same time.
Acceptance: every acceptance criterion is met, with evidence (test name and its passing output, or
the file and line). Security: RLS default deny and user_id = auth.uid() on any new table with a
two-student test; Zod validation returning 400 on every new route; no service role key outside
server code; device tokens and pairing codes stored only as hashes; nothing logs tokens, emails,
resume text or job descriptions; no .env changes; no auto-submit without an explicit Approve.
Return verdict accept or reject, and for reject the unmet criteria and security findings, each with
evidence and the fix."""


def f(t, required=True):
    return {"type": t, "required": required}


def rec(**fields):
    return {"kind": "record", "fields": fields}


def bind(*names):
    return [{"target": [n], "value": {"source": "state", "path": [n]}} for n in names]


def write(node, channel, path, target):
    return {"value": {"node": node, "channel": channel, "path": path}, "target": target}


def sig(node, field, labels):
    return {"kind": "in", "value": {"name": node, "source": "signal", "field": field}, "labels": labels}


def err(node):
    return {"kind": "in", "value": {"name": node, "source": "error", "field": None}, "labels": ERRORS}


def find(node, name):
    if node.get("name") == name:
        return node
    kids = list(node.get("children", [])) + [b.get("node", b) for b in node.get("branches", [])]
    kids += [node[k] for k in ("otherwise", "body") if node.get(k)]
    for k in kids:
        hit = find(k, name)
        if hit:
            return hit
    return None


def build():
    tpl = json.loads(subprocess.run(
        ["zeroshot", "template", "show", "software-change", "--pr", "--json"],
        capture_output=True, text=True, check=True).stdout)
    tstate = tpl["root"]["state"]["fields"]
    deliver = copy.deepcopy(find(tpl["root"], "deliver"))
    delivery_result = copy.deepcopy(find(tpl["root"], "delivery_result"))

    state_fields = {
        "task": f(S), "issueNumber": f(S), "issueTitle": f(S),
        "brief": f(S), "commitArea": f(S), "tier": f(S), "tierReason": f(S),
        "redFeedback": f(S), "rounds": f(S), "checkFeedback": f(S),
        "codeFeedback": f(S), "acceptanceFeedback": f(S), "deliveryFeedback": f(S),
        "title": f(S), "description": f(S), "remainingGaps": f(S),
    }
    # delivery plumbing, typed exactly as the installed template types it
    for k in ("continueItems", "reviewResponses", "phase", "headRevision", "links", "mode",
              "outcome", "pullRequestId", "repository", "targetBranch", "version"):
        state_fields[k] = tstate[k]
    state = rec(**state_fields)

    def group(kind, name, promoted=(), **rest):
        return {"kind": kind, "name": name, "state": copy.deepcopy(state),
                "promotedStatePaths": [[p] for p in promoted], **rest}

    def cont(name):  # no-op "continue to next loop round", same trick as the template
        return {"kind": "map", "name": name, "state": copy.deepcopy(state),
                "over": {"source": "state", "path": ["continueItems"]},
                "maxItems": 1, "promotedStatePaths": [],
                "body": {"kind": "fail", "name": name + "_invalid", "reason": "invalid_retry_state"}}

    advisor = {
        "kind": "step", "name": "advisor", "worker": "nuworks.advisor@1", "instructions": ADVISOR,
        "input": rec(task=f(S), issueNumber=f(S), issueTitle=f(S)),
        "output": rec(brief=f(S), commit_area=f(S), tier=f(S), tier_reason=f(S)),
        "inputBindings": bind("task", "issueNumber", "issueTitle"),
        "writeBindings": [write("advisor", "out", ["brief"], ["brief"]),
                          write("advisor", "out", ["commit_area"], ["commitArea"]),
                          write("advisor", "out", ["tier"], ["tier"]),
                          write("advisor", "out", ["tier_reason"], ["tierReason"])],
        "attempts": 1,
    }
    test_writer = {
        "kind": "step", "name": "test_writer", "worker": "nuworks.test-writer@1", "instructions": TEST_WRITER,
        "input": rec(task=f(S), brief=f(S), redFeedback=f(S)),
        "output": rec(test_files=f({"kind": "array", "items": S})),
        "inputBindings": bind("task", "brief", "redFeedback"), "writeBindings": [], "attempts": 1,
    }
    red_gate = {
        "kind": "verifier", "name": "red_gate", "worker": "nuworks.red-gate@1",
        "input": rec(commitArea=f(S), issueTitle=f(S), issueNumber=f(S), brief=f(S)), "output": NULL,
        "inputBindings": bind("commitArea", "issueTitle", "issueNumber", "brief"),
        "writeBindings": [write("red_gate", "diagnostic", ["message"], ["redFeedback"])],
        "attempts": 1, "signals": {"red": ["failing", "not_failing"]}, "diagnostic": MESSAGE,
    }
    red_loop = group("loop", "red_loop", ["redFeedback"], maxIterations=4,
                     until=sig("red_gate", "red", ["failing"]),
                     body=group("seq", "red_iteration", ["redFeedback"], children=[test_writer, red_gate]))

    round_counter = {
        "kind": "verifier", "name": "round_counter", "worker": "nuworks.round-counter@1",
        "input": rec(tier=f(S), rounds=f(S)), "output": rec(rounds=f(S)),
        "inputBindings": bind("tier", "rounds"),
        "writeBindings": [write("round_counter", "out", ["rounds"], ["rounds"])],
        "attempts": 1, "signals": {"tier": ["haiku", "opus", "sonnet"]}, "diagnostic": rec(),
    }

    def implementer(name):
        return {
            "kind": "step", "name": name, "worker": "nuworks.implementer@1", "instructions": IMPLEMENTER,
            "input": rec(task=f(S), issueNumber=f(S), brief=f(S), checkFeedback=f(S), codeFeedback=f(S),
                         acceptanceFeedback=f(S), deliveryFeedback=f(S)),
            "output": rec(title=f(S), description=f(S), remaining_gaps=f(S)),
            "inputBindings": bind("task", "issueNumber", "brief", "checkFeedback", "codeFeedback",
                                  "acceptanceFeedback", "deliveryFeedback"),
            "writeBindings": [write(name, "out", ["title"], ["title"]),
                              write(name, "out", ["description"], ["description"]),
                              write(name, "out", ["remaining_gaps"], ["remainingGaps"])],
            "attempts": 1,
        }

    impl_paths = ["title", "description", "remainingGaps"]
    implement = group("choice", "implement", impl_paths,
                      branches=[{"when": sig("round_counter", "tier", ["haiku"]), "node": implementer("impl_haiku")},
                                {"when": sig("round_counter", "tier", ["sonnet"]), "node": implementer("impl_sonnet")}],
                      otherwise=implementer("impl_opus"))
    green_gate = {
        "kind": "verifier", "name": "green_gate", "worker": "nuworks.green-gate@1",
        "input": NULL, "output": NULL, "inputBindings": [],
        "writeBindings": [write("green_gate", "diagnostic", ["message"], ["checkFeedback"])],
        "attempts": 1, "signals": {"checks": ["failed", "passed"]}, "diagnostic": MESSAGE,
    }

    def reviewer(name, worker, instructions, target):
        return {
            "kind": "verifier", "name": name, "worker": worker, "instructions": instructions,
            "input": rec(task=f(S), brief=f(S)), "output": NULL, "inputBindings": bind("task", "brief"),
            "writeBindings": [write(name, "diagnostic", ["message"], [target])],
            "attempts": 1, "signals": VERDICT, "diagnostic": MESSAGE,
        }

    reviews = group("par", "reviews", ["codeFeedback", "acceptanceFeedback"], join={"kind": "all"},
                    branches=[reviewer("code", "nuworks.code-review@1", CODE_REVIEW, "codeFeedback"),
                              reviewer("security", "nuworks.security-review@1", SECURITY_REVIEW, "acceptanceFeedback")])
    def restate(node):  # template groups carry the template's state; give them ours
        if "state" in node:
            node["state"] = copy.deepcopy(state)
        for k in node.get("children", []) + [b.get("node", b) for b in node.get("branches", [])]:
            restate(k)
        for k in ("otherwise", "body"):
            if node.get(k):
                restate(node[k])

    restate(delivery_result)
    pr_delivery = group("seq", "pull_request_delivery", ["deliveryFeedback", "phase"],
                        children=[deliver, delivery_result])
    review_result = group("choice", "review_result", ["deliveryFeedback", "phase"],
                          branches=[{"when": {"kind": "any", "guards": [err("code"), err("security")]},
                                     "node": {"kind": "fail", "name": "review_failed", "reason": "review_failed"}},
                                    {"when": {"kind": "all", "guards": [sig("code", "verdict", ["accepted"]),
                                                                        sig("security", "verdict", ["accepted"])]},
                                     "node": pr_delivery}],
                          otherwise=cont("review_retry"))
    reviewed = group("seq", "reviewed", ["codeFeedback", "acceptanceFeedback", "deliveryFeedback", "phase"],
                     children=[reviews, review_result])
    after_checks = group("choice", "after_checks", ["codeFeedback", "acceptanceFeedback", "deliveryFeedback", "phase"],
                         branches=[{"when": sig("green_gate", "checks", ["passed"]), "node": reviewed}],
                         otherwise=cont("checks_retry"))
    iter_paths = ["rounds", *impl_paths, "checkFeedback", "codeFeedback", "acceptanceFeedback",
                  "deliveryFeedback", "phase"]
    change_loop = group("loop", "change_loop", [], maxIterations=8,
                        body=group("seq", "change_iteration", iter_paths,
                                   children=[round_counter, implement, green_gate, after_checks]))
    build_seq = group("seq", "build", [], children=[
        change_loop, {"kind": "fail", "name": "change_attempts_exhausted", "reason": "change_attempts_exhausted"}])
    red_result = group("choice", "red_result", [],
                       branches=[{"when": {"kind": "in", "value": {"name": "red_loop", "source": "group",
                                                                   "field": "terminated"}, "labels": ["converged"]},
                                  "node": build_seq}],
                       otherwise={"kind": "fail", "name": "red_tests_not_failing", "reason": "red_tests_not_failing"})
    graph = {
        "profile": "openengine.graph.full/v1",
        "initialInput": rec(task=f(S), issueNumber=f(S), issueTitle=f(S)),
        "policy": {"policy": "policy.native-v2@1", "default": "deny"},
        "root": group("seq", "run", [], children=[advisor, red_loop, red_result]),
    }

    with open(os.path.join(HERE, "graph.json"), "w") as fh:
        json.dump(graph, fh, indent=2)
        fh.write("\n")


def runtime():
    py = lambda s: {"kind": "script", "command": ["python3", os.path.join(SCRIPTS, s)]}
    opus = "claude-opus-5-5"
    return {
        "harness": "claude", "provider": "anthropic",
        "nodes": {
            "advisor": {"kind": "agent", "model": opus, "effort": "high"},
            "test_writer": {"kind": "agent", "model": opus, "effort": "medium", "sessionScope": "node_instance"},
            "red_gate": py("red_gate.py"),
            "round_counter": py("round_counter.py"),
            "impl_haiku": {"kind": "agent", "model": "claude-haiku-5-5", "effort": "medium", "sessionScope": "node_instance"},
            "impl_sonnet": {"kind": "agent", "model": "claude-sonnet-5-5", "effort": "medium", "sessionScope": "node_instance"},
            "impl_opus": {"kind": "agent", "model": opus, "effort": "high", "sessionScope": "node_instance"},
            "green_gate": py("green_gate.py"),
            "code": {"kind": "agent", "lane": {"harness": "codex", "provider": "openai"},
                     "model": "gpt-6-astra", "effort": "high", "sessionScope": "execution"},
            "security": {"kind": "agent", "model": opus, "effort": "high", "sessionScope": "execution"},
            "deliver": {"kind": "git_delivery"},
        },
    }


if __name__ == "__main__":
    if sys.argv[1:2] == ["--runtime"] and len(sys.argv) == 3:
        with open(sys.argv[2], "w") as fh:
            json.dump(runtime(), fh, indent=2)
    else:
        build()
