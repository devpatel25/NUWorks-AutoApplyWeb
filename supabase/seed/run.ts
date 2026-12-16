// pnpm --filter @nuworks/supabase-tests seed
// Needs SEED_DATABASE_URL (owner connection string), SEED_TARGET and, for staging, SEED_STAGING_REF
// (see guard.ts), from
// the shell or an untracked env file. Prints counts only, never the URL.
import pg from "pg";
import { applySeed, runInTransaction } from "./apply-seed.ts";
import { assertSafeTarget, resolveDemoEmail } from "./guard.ts";
import { buildSeed } from "./seed-data.ts";

const url = process.env.SEED_DATABASE_URL;
if (!url) throw new Error("seed: SEED_DATABASE_URL is not set");
assertSafeTarget(url, process.env);

const seed = buildSeed(new Date(), resolveDemoEmail(process.env));
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await runInTransaction(client, () => applySeed(client, seed));
  console.log(
    `seeded ${seed.jobs.length} jobs, ${seed.applications.length} applications, ${seed.documents.length} documents`,
  );
} finally {
  await client.end();
}
