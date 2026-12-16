// The seed must never touch production: a local database, or a hosted one whose project ref
// the operator names in SEED_STAGING_REF and that ref appears in the host or the username.
import { describe, expect, it } from "vitest";
import { assertSafeTarget, resolveDemoEmail } from "./guard.ts";

const LOCAL = "postgresql://postgres:x@127.0.0.1:54322/postgres";
const DIRECT =
  "postgresql://postgres:x@db.stagingref.supabase.co:5432/postgres";
const POOLER =
  "postgresql://postgres.stagingref:x@aws-0-us-east-1.pooler.supabase.com:6543/postgres";
const STAGING = { SEED_TARGET: "staging", SEED_STAGING_REF: "stagingref" };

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
    expect(() => assertSafeTarget(DIRECT, { SEED_TARGET: "local" })).toThrow(
      /local/,
    );
  });

  it("allows staging when the ref is in the direct host", () => {
    expect(() => assertSafeTarget(DIRECT, STAGING)).not.toThrow();
  });

  it("allows staging when the ref is only in the pooler username", () => {
    expect(() => assertSafeTarget(POOLER, STAGING)).not.toThrow();
  });

  it("refuses staging without SEED_STAGING_REF or with a different ref", () => {
    expect(() => assertSafeTarget(DIRECT, { SEED_TARGET: "staging" })).toThrow(
      /SEED_STAGING_REF/,
    );
    for (const url of [DIRECT, POOLER])
      expect(() =>
        assertSafeTarget(url, { ...STAGING, SEED_STAGING_REF: "otherref" }),
      ).toThrow(/SEED_STAGING_REF/);
  });

  it("refuses a shared pooler host whose username is another project", () => {
    const prodViaPooler =
      "postgresql://postgres.prodref:x@aws-0-us-east-1.pooler.supabase.com:6543/postgres";
    expect(() => assertSafeTarget(prodViaPooler, STAGING)).toThrow(
      /SEED_STAGING_REF/,
    );
  });

  it("refuses a non-Supabase host even when the ref appears in it", () => {
    expect(() =>
      assertSafeTarget(
        "postgresql://postgres:x@db.stagingref.example.com:5432/postgres",
        STAGING,
      ),
    ).toThrow(/supabase/);
  });

  it("refuses in a production environment, local or staging", () => {
    expect(() =>
      assertSafeTarget(LOCAL, { SEED_TARGET: "local", NODE_ENV: "production" }),
    ).toThrow(/production/);
    expect(() =>
      assertSafeTarget(DIRECT, { ...STAGING, VERCEL_ENV: "production" }),
    ).toThrow(/production/);
  });

  // Documented limit: the guard cannot know which project is production. It trusts that
  // SEED_STAGING_REF really is staging; naming the production ref as staging passes.
  it("cannot tell a mislabelled production ref from staging (limit)", () => {
    const prod = "postgresql://postgres:x@db.prodref.supabase.co:5432/postgres";
    expect(() =>
      assertSafeTarget(prod, { ...STAGING, SEED_STAGING_REF: "prodref" }),
    ).not.toThrow();
  });

  it("refuses when the ref equals PROD_REF from the shell", () => {
    expect(() =>
      assertSafeTarget(DIRECT, { ...STAGING, PROD_REF: "stagingref" }),
    ).toThrow(/PROD_REF/);
    expect(() =>
      assertSafeTarget(DIRECT, { ...STAGING, PROD_REF: "prodref" }),
    ).not.toThrow();
  });

  it("never echoes the connection string or password", () => {
    try {
      assertSafeTarget(DIRECT, { SEED_TARGET: "local" });
    } catch (e) {
      expect(String(e)).not.toContain("postgres:x");
    }
  });
});

// FR-ONB-1: hosted demo signs in through a real inbox, so the seed email is overridable.
describe("resolveDemoEmail", () => {
  it("defaults to the fictional demo address when unset or blank", () => {
    expect(resolveDemoEmail({})).toBe("demo.student@northeastern.edu");
    expect(resolveDemoEmail({ SEED_DEMO_EMAIL: "  " })).toBe(
      "demo.student@northeastern.edu",
    );
  });

  it("accepts an @northeastern.edu override, trimmed and lowercased", () => {
    expect(
      resolveDemoEmail({ SEED_DEMO_EMAIL: " Pat.El@Northeastern.EDU " }),
    ).toBe("pat.el@northeastern.edu");
  });

  it.each([
    "someone@gmail.com",
    "a@northeastern.edu.evil.com",
    "a@mail.northeastern.edu",
    "not an email@northeastern.edu",
    "a@@northeastern.edu",
  ])("refuses %s without echoing it", (bad) => {
    let msg = "";
    try {
      resolveDemoEmail({ SEED_DEMO_EMAIL: bad });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toMatch(/SEED_DEMO_EMAIL/);
    expect(msg).not.toContain(bad);
  });

  it("refuses a bare domain", () => {
    expect(() =>
      resolveDemoEmail({ SEED_DEMO_EMAIL: "@northeastern.edu" }),
    ).toThrow(/SEED_DEMO_EMAIL/);
  });
});
