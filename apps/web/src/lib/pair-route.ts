// FR-ONB-3 POST /api/agent/v1/pair: one-time code -> device token (shown once).
// No device token yet, so the limiter is per client IP (code guessing, A07).
// Nothing is logged: no code, token or error text (A09).
import { randomBytes } from "node:crypto";
import { PairRequest, PairResponse } from "@nuworks/contract";
import { hashDeviceToken, unauthorized } from "./agent-auth";
import { fieldErrors } from "./profile-form";
import { createRateLimiter } from "./rate-limit";
import { pairingStore, type PairingStore } from "./pairing-store";

// Dynamic lookup on purpose: Next.js bakes static dot reads of NEXT_PUBLIC_ variables into
// server chunks at build time, so a changed or removed value would go unseen.
const runtimeEnv = (name: string) => process.env[name];
// The contract wants an https origin; http only for a loopback dev stack (`supabase start`),
// the same exception the agent makes for its api url.
const LOCAL_DEV_URL = /^http:\/\/(localhost|127\.0\.0\.1)(:[0-9]{1,5})?\/?$/;
const usableSupabaseUrl = (url: string) =>
  PairResponse.shape.supabase_url.safeParse(url).success ||
  (LOCAL_DEV_URL.test(url) && URL.canParse(url));

export const makePairRoute =
  ({
    store,
    limiter,
    now = Date.now,
  }: {
    store: PairingStore;
    limiter: { check(key: string): Response | null };
    now?: () => number;
  }) =>
  async (req: Request): Promise<Response> => {
    try {
      // ponytail: x-forwarded-for is set by Vercel; spoofable elsewhere.
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
      const limited = limiter.check(ip || "unknown");
      if (limited) return limited;
      let json: unknown;
      try {
        json = await req.json();
      } catch {
        return Response.json({ error: "invalid_json" }, { status: 400 });
      }
      // Pasted codes may be lowercase or padded; codes are generated uppercase.
      if (json && typeof json === "object" && "code" in json) {
        const { code } = json;
        if (typeof code === "string")
          json = { ...json, code: code.trim().toUpperCase() };
      }
      const parsed = PairRequest.safeParse(json);
      if (!parsed.success)
        return Response.json(
          {
            error: "invalid_request",
            field_errors: fieldErrors(parsed.error.issues),
          },
          { status: 400 },
        );
      // Check settings before claiming: a misconfig must not burn the one-time code.
      const supabase_url = runtimeEnv("NEXT_PUBLIC_SUPABASE_URL");
      const supabase_anon_key = runtimeEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
      if (
        !supabase_url ||
        !usableSupabaseUrl(supabase_url) ||
        !supabase_anon_key
      )
        return Response.json(
          { error: "server_misconfigured" },
          { status: 500 },
        );
      // Same 401 for unknown, used and expired: no oracle.
      const user_id = await store.claimCode(
        hashDeviceToken(parsed.data.code),
        new Date(now()).toISOString(),
      );
      if (!user_id) return unauthorized();
      // If createDevice fails below, the code stays burned and the student gets a new one:
      // safer than un-burning a one-time code.
      const token = randomBytes(32).toString("base64url");
      const device_id = await store.createDevice({
        user_id,
        name: parsed.data.device_name,
        token_hash: hashDeviceToken(token),
      });
      return Response.json({
        device_id,
        token,
        supabase_url,
        supabase_anon_key,
      });
    } catch {
      return Response.json({ error: "internal_error" }, { status: 500 });
    }
  };

// 10 attempts a minute per IP against 8-char codes that live 10 minutes.
export const pairRoute = makePairRoute({
  store: pairingStore,
  limiter: createRateLimiter({ limit: 10 }),
});
