// FR-ONB-3: .env.example lists env NAMES only, never values (CLAUDE.md).
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const lines = readFileSync(
  new URL("../../../.env.example", import.meta.url),
  "utf8",
)
  .split("\n")
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"));

test("FR-ONB-3 .env.example names the Supabase vars with empty values", () => {
  const names = lines.map((l) => l.split("=")[0]);
  for (const n of [
    "SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
  ])
    expect(names).toContain(n);
});

test("FR-ONB-3 .env.example has no values after '='", () => {
  for (const l of lines) expect(l).toMatch(/^[A-Z][A-Z0-9_]*=$/);
});

test("FR-ONB-3 .env.example names SUPABASE_JWT_SECRET (POST /session)", () => {
  expect(lines.map((l) => l.split("=")[0])).toContain("SUPABASE_JWT_SECRET");
});
