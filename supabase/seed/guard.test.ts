// The seed must never touch production: local, or an explicitly named staging host only.
import { describe, expect, it } from "vitest";
import { assertSafeTarget } from "./guard.ts";

const LOCAL = "postgresql://postgres:x@127.0.0.1:54322/postgres";
const HOSTED =
  "postgresql://postgres:x@db.stagingref.supabase.co:5432/postgres";

describe("assertSafeTarget", () => {
  it("allows a local database when SEED_TARGET=local", () => {
    expect(() =>
      assertSafeTarget(LOCAL, { SEED_TARGET: "local" }),
    ).not.toThrow();
  });

  it("refuses when SEED_TARGET is missing or unknown", () => {
    expect(() => assertSafeTarget(LOCAL, {})).toThrow(/SEED_TARGET/);
    expect(() => assertSafeTarget(LOCAL, { SEED_TARGET: "prod" })).toThrow();
  });

  it("refuses a hosted host claimed as local", () => {
    expect(() => assertSafeTarget(HOSTED, { SEED_TARGET: "local" })).toThrow(
      /local/,
    );
  });

  it("allows staging only when SEED_STAGING_HOST equals the target host", () => {
    const env = {
      SEED_TARGET: "staging",
      SEED_STAGING_HOST: "db.stagingref.supabase.co",
    };
    expect(() => assertSafeTarget(HOSTED, env)).not.toThrow();
    expect(() =>
      assertSafeTarget(HOSTED, {
        ...env,
        SEED_STAGING_HOST: "db.other.supabase.co",
      }),
    ).toThrow(/SEED_STAGING_HOST/);
    expect(() => assertSafeTarget(HOSTED, { SEED_TARGET: "staging" })).toThrow(
      /SEED_STAGING_HOST/,
    );
  });

  it("refuses anything that looks like production, even when allowed", () => {
    const prod = "postgresql://postgres:x@db.prodref.supabase.co:5432/postgres";
    const env = {
      SEED_TARGET: "staging",
      SEED_STAGING_HOST: "db.prodref.supabase.co",
    };
    expect(() => assertSafeTarget(prod, env)).toThrow(/production/);
    expect(() =>
      assertSafeTarget(LOCAL, { SEED_TARGET: "local", NODE_ENV: "production" }),
    ).toThrow(/production/);
    expect(() =>
      assertSafeTarget(LOCAL, {
        SEED_TARGET: "local",
        VERCEL_ENV: "production",
      }),
    ).toThrow(/production/);
  });

  it("never echoes the connection string or password", () => {
    try {
      assertSafeTarget(HOSTED, { SEED_TARGET: "local" });
    } catch (e) {
      expect(String(e)).not.toContain("postgres:x");
    }
  });
});
