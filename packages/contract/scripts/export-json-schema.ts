// FR-AGT-3: writes generated/agent-v1/<SchemaName>.json for the Python agent.
// Run: pnpm --filter @nuworks/contract gen. Never hand-edit the output.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import * as contract from "../src/agent-v1.ts";

export const OUT_DIR = fileURLToPath(
  new URL("../generated/agent-v1", import.meta.url),
);

export function generateJsonSchemas(): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(contract).map(([name, schema]) => [
      name,
      z.toJSONSchema(schema, { target: "draft-2020-12" }),
    ]),
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  for (const [name, json] of Object.entries(generateJsonSchemas()))
    writeFileSync(
      join(OUT_DIR, `${name}.json`),
      JSON.stringify(json, null, 2) + "\n",
    );
}
