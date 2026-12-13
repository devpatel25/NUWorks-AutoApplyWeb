// FR-ONB-2 web app shell: security headers (issue #8, PRD section 7, OWASP A05).
import { describe, expect, test } from "vitest";
import {
  buildContentSecurityPolicy,
  securityHeaders,
} from "../src/lib/security-headers";

function directives(csp: string): Map<string, string[]> {
  return new Map(
    csp
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const [name = "", ...values] = d.split(/\s+/);
        return [name, values];
      }),
  );
}

function header(dev: boolean, key: string): string | undefined {
  return securityHeaders({ dev }).find(
    (h) => h.key.toLowerCase() === key.toLowerCase(),
  )?.value;
}

describe.each([false, true])("dev=%s", (dev) => {
  const csp = directives(buildContentSecurityPolicy({ dev }));

  test("CSP forbids framing, plugins and foreign base or form targets", () => {
    expect(csp.get("default-src")).toEqual(["'self'"]);
    expect(csp.get("frame-ancestors")).toEqual(["'none'"]);
    expect(csp.get("object-src")).toEqual(["'none'"]);
    expect(csp.get("base-uri")).toEqual(["'self'"]);
    expect(csp.get("form-action")).toEqual(["'self'"]);
  });

  test("CSP lets the browser talk only to the app itself and Supabase", () => {
    // FR-ONB-1: dev builds also reach the local Supabase from `supabase start`.
    const local = dev ? ["http://127.0.0.1:54321", "ws://127.0.0.1:54321"] : [];
    expect(new Set(csp.get("connect-src"))).toEqual(
      new Set([
        "'self'",
        "https://*.supabase.co",
        "wss://*.supabase.co",
        ...local,
      ]),
    );
  });

  test("CSP allows the service worker and manifest from the app only", () => {
    expect(csp.get("worker-src")).toEqual(["'self'"]);
    expect(csp.get("manifest-src")).toEqual(["'self'"]);
  });

  test("the Content-Security-Policy header is the built policy", () => {
    expect(header(dev, "Content-Security-Policy")).toBe(
      buildContentSecurityPolicy({ dev }),
    );
  });

  test("HSTS lasts at least a year and covers subdomains", () => {
    const hsts = header(dev, "Strict-Transport-Security") ?? "";
    const maxAge = Number(/max-age=(\d+)/.exec(hsts)?.[1]);
    expect(maxAge).toBeGreaterThanOrEqual(31_536_000);
    expect(hsts).toContain("includeSubDomains");
  });

  test("HSTS does not ask for the browser preload list before a domain is chosen", () => {
    expect(header(dev, "Strict-Transport-Security")).not.toContain("preload");
  });

  test("legacy framing, sniffing, referrer and device-permission headers are set", () => {
    expect(header(dev, "X-Frame-Options")).toBe("DENY");
    expect(header(dev, "X-Content-Type-Options")).toBe("nosniff");
    expect(header(dev, "Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    const permissions = header(dev, "Permissions-Policy") ?? "";
    for (const feature of ["camera=()", "microphone=()", "geolocation=()"]) {
      expect(permissions).toContain(feature);
    }
  });
});

test("unsafe-eval is allowed only in development, for React's dev tooling", () => {
  expect(
    directives(buildContentSecurityPolicy({ dev: true })).get("script-src"),
  ).toContain("'unsafe-eval'");
  expect(
    directives(buildContentSecurityPolicy({ dev: false })).get("script-src"),
  ).not.toContain("'unsafe-eval'");
});

test("production upgrades insecure requests; development on http://localhost does not", () => {
  expect(
    directives(buildContentSecurityPolicy({ dev: false })).has(
      "upgrade-insecure-requests",
    ),
  ).toBe(true);
  expect(
    directives(buildContentSecurityPolicy({ dev: true })).has(
      "upgrade-insecure-requests",
    ),
  ).toBe(false);
});
