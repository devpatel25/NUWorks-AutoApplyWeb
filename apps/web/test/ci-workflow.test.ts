// Issue #7 (CI, no FR ID): the CI workflow gates every PR and push to main.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const ci = () =>
  readFileSync(
    new URL("../../../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  );

test("workflow is named CI (claude-pr-babysitter listens for it) and runs on PRs and pushes to main", () => {
  const yml = ci();
  expect(yml).toMatch(/^name: CI$/m);
  expect(yml).toMatch(/^\s+pull_request:/m);
  expect(yml).toMatch(/push:\s*\n\s+branches:\s*\[\s*main\s*\]/);
});

test("only GITHUB_TOKEN: no secrets referenced, top-level permissions are read-only", () => {
  const yml = ci();
  expect(yml).not.toMatch(/secrets\./);
  expect(yml).toMatch(/^permissions:\s*\n\s+contents: read$/m);
});

test("every action is pinned to a full commit SHA with a version comment", () => {
  const uses = ci().match(/uses:.*$/gm) ?? [];
  expect(uses.length).toBeGreaterThan(0);
  for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40} # v\S+/);
});

test.each(["check", "test", "pgtap", "security", "agent"])(
  "job %s exists",
  (job) => {
    expect(ci()).toMatch(new RegExp(`^  ${job}:$`, "m"));
  },
);

test("security gates: gitleaks, pnpm audit at high, CodeQL", () => {
  const yml = ci();
  expect(yml).toMatch(/gitleaks/);
  expect(yml).toMatch(/pnpm audit --audit-level[ =]high/);
  expect(yml).toMatch(/github\/codeql-action\/init@/);
  expect(yml).toMatch(/github\/codeql-action\/analyze@/);
});

test("pgtap and agent jobs skip their tools when supabase/ or agent/ is absent", () => {
  const yml = ci();
  expect(yml).toMatch(/test -d supabase/);
  expect(yml).toMatch(/supabase test db/);
  expect(yml).toMatch(/test -d agent/);
  expect(yml).toMatch(/--cov-fail-under=70/);
});
