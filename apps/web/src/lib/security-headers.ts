// Security headers for every route (PRD section 7, OWASP A05).
//
// script-src keeps 'unsafe-inline' because Next.js injects inline bootstrap scripts. Removing it needs a
// per-request nonce set in proxy.ts, which forces dynamic rendering; revisit once auth lands.

export type Header = { key: string; value: string };

const SUPABASE = ["https://*.supabase.co", "wss://*.supabase.co"];
// FR-ONB-1: `supabase start` serves Auth on this port; dev builds only.
const LOCAL_SUPABASE = ["http://127.0.0.1:54321", "ws://127.0.0.1:54321"];

export function buildContentSecurityPolicy({ dev }: { dev: boolean }): string {
  const directives: [string, ...string[]][] = [
    ["default-src", "'self'"],
    [
      "script-src",
      "'self'",
      "'unsafe-inline'",
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    ["style-src", "'self'", "'unsafe-inline'"],
    ["img-src", "'self'", "data:", "blob:"],
    ["font-src", "'self'"],
    ["connect-src", "'self'", ...SUPABASE, ...(dev ? LOCAL_SUPABASE : [])],
    ["worker-src", "'self'"],
    ["manifest-src", "'self'"],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
  ];
  if (!dev) directives.push(["upgrade-insecure-requests"]);
  return directives.map((d) => d.join(" ")).join("; ");
}

export function securityHeaders({ dev }: { dev: boolean }): Header[] {
  return [
    {
      key: "Content-Security-Policy",
      value: buildContentSecurityPolicy({ dev }),
    },
    {
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains",
    },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
    },
  ];
}
