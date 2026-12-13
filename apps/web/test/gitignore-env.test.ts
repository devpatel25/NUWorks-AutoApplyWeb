// OWASP A02/A05: every .env* except .env.example is gitignored, so a real secret file can't be
// committed by accident (CLAUDE.md: keep keys in .env.local; .env.example lists names only).
// Checked in a scratch repo holding only the committed .gitignore, so a developer's own
// .git/info/exclude or global ignore file can't hide a gap.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, test } from "vitest";

const gitignore = fileURLToPath(
  new URL("../../../.gitignore", import.meta.url),
);
const env = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
};
let dir = "";
const git = (...args: string[]) =>
  spawnSync("git", args, { cwd: dir, env }).status;
const ignored = (path: string) => git("check-ignore", "-q", path) === 0;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "gitignore-env-"));
  copyFileSync(gitignore, join(dir, ".gitignore"));
  git("init", "-q");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test.each([
  ".env",
  ".env.local",
  ".env.production.local",
  ".env.development",
  "apps/web/.env.local",
])("A02 %s is gitignored", (path) => {
  expect(ignored(path)).toBe(true);
});

test("A02 .env.example stays tracked (names only)", () => {
  expect(ignored(".env.example")).toBe(false);
  expect(ignored("apps/web/.env.example")).toBe(false);
});
