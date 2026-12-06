// FR-AGT-3 AC-6: committed JSON Schema files match a fresh in-memory export.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { generateJsonSchemas, OUT_DIR } from "../scripts/export-json-schema";

const generated = generateJsonSchemas();

test("FR-AGT-3 exports the 15 route schemas plus DocType and NuworksSessionState", () =>
  expect(Object.keys(generated)).toHaveLength(17));

test("FR-AGT-3 generated/agent-v1 holds exactly one file per schema", () =>
  expect(readdirSync(OUT_DIR).sort()).toEqual(
    Object.keys(generated)
      .map((name) => `${name}.json`)
      .sort(),
  ));

test.each(Object.keys(generated))(
  "FR-AGT-3 generated/agent-v1/%s.json is up to date (run pnpm --filter @nuworks/contract gen)",
  (name) =>
    expect(
      JSON.parse(readFileSync(join(OUT_DIR, `${name}.json`), "utf8")),
    ).toEqual(generated[name]),
);

test("FR-AGT-3 StatusUpdateRequest export keeps the failed-needs-reason rule", () =>
  expect(JSON.stringify(generated.StatusUpdateRequest)).toContain(
    '"required":["status","failure_reason"]',
  ));
