// pnpm --filter @nuworks/supabase-tests seed
// Needs SEED_DATABASE_URL (owner connection string) and SEED_TARGET (see guard.ts), both from
// the shell or an untracked env file. Prints counts only, never the URL.
import pg from "pg";
import { applySeed } from "./apply-seed.ts";
import { assertSafeTarget } from "./guard.ts";
import { buildSeed } from "./seed-data.ts";

const url = process.env.SEED_DATABASE_URL;
if (!url) throw new Error("seed: SEED_DATABASE_URL is not set");
assertSafeTarget(url, process.env);

const seed = buildSeed(new Date());
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query("begin");
  await applySeed(client, seed);
  await client.query("commit");
  console.log(
    `seeded ${seed.jobs.length} jobs, ${seed.applications.length} applications, ${seed.documents.length} documents`,
  );
} catch (e) {
  await client.query("rollback");
  throw e;
} finally {
  await client.end();
}
