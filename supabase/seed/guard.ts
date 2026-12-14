// The seed writes demo rows with a database owner connection, so it only runs against a local
// stack or a staging host the operator names exactly. Messages never include the URL.
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function assertSafeTarget(
  dbUrl: string,
  env: Record<string, string | undefined>,
): void {
  let host: string;
  try {
    host = new URL(dbUrl).hostname.toLowerCase();
  } catch {
    throw new Error("seed: database url is not a valid URL");
  }
  if (env.NODE_ENV === "production" || env.VERCEL_ENV === "production")
    throw new Error("seed: refusing to run in a production environment");
  if (/prod/.test(host))
    throw new Error("seed: target host looks like production, refusing");

  if (env.SEED_TARGET === "local") {
    if (!LOCAL_HOSTS.has(host))
      throw new Error("seed: SEED_TARGET=local but the host is not local");
    return;
  }
  if (env.SEED_TARGET === "staging") {
    if (!env.SEED_STAGING_HOST || env.SEED_STAGING_HOST.toLowerCase() !== host)
      throw new Error(
        "seed: SEED_STAGING_HOST must equal the target host exactly",
      );
    return;
  }
  throw new Error("seed: set SEED_TARGET=local or SEED_TARGET=staging");
}
