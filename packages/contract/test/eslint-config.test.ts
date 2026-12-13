// Issue #33 (chore/ci, no FR): root ESLint flat config enforces no-explicit-any.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const root = resolve(__dirname, "../../..");

function lint(code: string) {
  return spawnSync(
    "pnpm",
    [
      "exec",
      "eslint",
      "--stdin",
      "--stdin-filename",
      "packages/contract/src/tmp.ts",
    ],
    { cwd: root, input: code, encoding: "utf8" },
  );
}

test("#33 root eslint.config.mjs exists", () => {
  expect(existsSync(resolve(root, "eslint.config.mjs"))).toBe(true);
});

test("#33 no-explicit-any is an error", () => {
  const r = lint("export const x: any = 1;\n");
  expect(r.status).not.toBe(0);
  expect(r.stdout).toContain("no-explicit-any");
});

test("#33 clean typed code passes", () => {
  const r = lint("export const x: number = 1;\n");
  expect(r.status).toBe(0);
});

test("#33 root lint script runs eslint", () => {
  const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  expect(pkg.scripts.lint).toContain("eslint");
});
