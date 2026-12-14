// Runs the seed against the local stack (`supabase start`) inside a transaction that is rolled
// back, so other suites sharing the stack never see the demo rows. Skips when it isn't running.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applySeed } from "./apply-seed.ts";
import { buildSeed } from "./seed-data.ts";

const supabaseDir = fileURLToPath(new URL("..", import.meta.url));

function localDbUrl(): string | null {
  try {
    const out = execFileSync("supabase", ["status", "-o", "env"], {
      cwd: supabaseDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return /^DB_URL="?([^"\n]+)"?$/m.exec(out)?.[1] ?? null;
  } catch {
    return null;
  }
}

const url = localDbUrl();
const seed = buildSeed(new Date("2026-12-13T15:00:00Z"));

describe.skipIf(!url)("applySeed (local database)", () => {
  const client = new pg.Client({ connectionString: url ?? undefined });
  beforeAll(async () => {
    await client.connect();
  });
  afterAll(async () => {
    await client.end();
  });

  const count = async (sql: string, args: unknown[] = []) =>
    Number((await client.query(sql, args)).rows[0].n);

  it("inserts every status and outcome, and a rerun changes nothing", async () => {
    await client.query("begin");
    try {
      await applySeed(client, seed);
      const snap = async () =>
        (
          await client.query(
            `select status, outcome, count(*)::int n from public.applications
              where user_id = $1 group by 1, 2 order by 1, 2`,
            [seed.user.id],
          )
        ).rows;
      const first = await snap();
      expect(new Set(first.map((r) => r.status)).size).toBe(9);
      expect(new Set(first.map((r) => r.outcome).filter(Boolean)).size).toBe(3);

      await applySeed(client, seed);
      expect(await snap()).toEqual(first);
      expect(
        await count("select count(*) n from public.jobs where user_id = $1", [
          seed.user.id,
        ]),
      ).toBe(seed.jobs.length);
      expect(
        await count(
          "select count(*) n from public.profiles where user_id = $1 and email = $2",
          [seed.user.id, seed.user.email],
        ),
      ).toBe(1);
      // the status guard is back on before the transaction ends
      expect(
        await count(
          `select count(*) n from pg_trigger
            where tgname = 'applications_status_guard' and tgenabled = 'O'`,
        ),
      ).toBe(1);
    } finally {
      await client.query("rollback");
    }
  });
});
