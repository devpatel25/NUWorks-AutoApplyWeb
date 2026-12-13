// Issue #33 (chore/ci, no FR): the root lint script must actually lint with ESLint on the whole repo.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";

const root = resolve(__dirname, "../../..");

test("#33 root lint script ends by running eslint on the whole repo", () => {
  const pkg = JSON.parse(
    readFileSync(resolve(root, "package.json"), "utf8"),
  ) as {
    scripts: Record<string, string>;
  };
  expect(pkg.scripts.lint).toMatch(/&&\s*eslint \.$/);
});
