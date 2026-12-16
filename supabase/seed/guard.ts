// The seed writes demo rows with a database owner connection, so it only runs against a local
// stack or a hosted project the operator names by ref. Messages never include the URL.
//
// Limit: the guard cannot know which project is production. It trusts SEED_STAGING_REF to be
// staging; naming the production ref there passes. What it does catch is a URL that points at
// some other project than the one named, including shared poolers (ref only in the username).
import { DEFAULT_DEMO_EMAIL } from "./seed-data.ts";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function assertSafeTarget(
  dbUrl: string,
  env: Record<string, string | undefined>,
): void {
  let url: URL;
  try {
    url = new URL(dbUrl);
  } catch {
    throw new Error("seed: database url is not a valid URL");
  }
  const host = url.hostname.toLowerCase();
  if (env.NODE_ENV === "production" || env.VERCEL_ENV === "production")
    throw new Error("seed: refusing to run in a production environment");

  if (env.SEED_TARGET === "local") {
    if (!LOCAL_HOSTS.has(host))
      throw new Error("seed: SEED_TARGET=local but the host is not local");
    return;
  }
  if (env.SEED_TARGET === "staging") {
    const ref = env.SEED_STAGING_REF?.toLowerCase();
    if (!ref || !/^[a-z0-9]+$/.test(ref))
      throw new Error("seed: SEED_STAGING_REF must be the staging project ref");
    if (env.PROD_REF && ref === env.PROD_REF.toLowerCase())
      throw new Error("seed: SEED_STAGING_REF equals PROD_REF, refusing");
    if (!/\.supabase\.(co|com)$/.test(host))
      throw new Error("seed: staging target is not a supabase host");
    // db.<ref>.supabase.co, or a shared pooler host with the ref in the user: postgres.<ref>
    const user = decodeURIComponent(url.username).toLowerCase();
    if (host !== `db.${ref}.supabase.co` && user !== `postgres.${ref}`)
      throw new Error(
        "seed: SEED_STAGING_REF matches neither the host nor the username",
      );
    return;
  }
  throw new Error("seed: set SEED_TARGET=local or SEED_TARGET=staging");
}

// Hosted demo signs in through a real inbox: SEED_DEMO_EMAIL replaces the fictional address.
// Checked before the database is touched; the message never repeats the value.
export function resolveDemoEmail(
  env: Record<string, string | undefined>,
): string {
  const raw = env.SEED_DEMO_EMAIL?.trim();
  if (!raw) return DEFAULT_DEMO_EMAIL;
  const email = raw.toLowerCase();
  if (!/^[a-z0-9._%+-]+@northeastern\.edu$/.test(email))
    throw new Error(
      "seed: SEED_DEMO_EMAIL must be a valid @northeastern.edu address",
    );
  return email;
}
