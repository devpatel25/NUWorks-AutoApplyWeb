// FR-ONB-2 web app shell: Next.js applies the security headers to every route (issue #8, OWASP A05).
import { expect, test } from "vitest";
import nextConfig from "../next.config";
import { securityHeaders } from "../src/lib/security-headers";

async function rules() {
  expect(nextConfig.headers).toBeTypeOf("function");
  return nextConfig.headers!();
}

test("every route gets the production security headers outside `next dev`", async () => {
  const all = (await rules()).find((r) => r.source === "/:path*");
  expect(all?.headers).toEqual(securityHeaders({ dev: false }));
});

test("the service worker is never cached and may only run same-origin script", async () => {
  const sw = (await rules()).find((r) => r.source === "/sw.js");
  const get = (key: string) => sw?.headers.find((h) => h.key === key)?.value;
  expect(get("Cache-Control")).toContain("no-cache");
  expect(get("Content-Security-Policy")).toBe(
    "default-src 'self'; script-src 'self'",
  );
});

test("the X-Powered-By header is off so the framework is not advertised", () => {
  expect(nextConfig.poweredByHeader).toBe(false);
});
