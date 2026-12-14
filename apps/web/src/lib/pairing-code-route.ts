// FR-ONB-3 POST /api/pairing-codes: a signed-in student gets a one-time code
// for `agent pair`. The code lives 10 minutes, only its hash is stored, and
// asking again burns the older unused codes. The student comes from the
// Supabase access token, never the body. Nothing is logged (A09).
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { hashDeviceToken, unauthorized } from "./agent-auth";
import { codeStore, lookupUser as supabaseUser } from "./pairing-code-store";
import { createRateLimiter } from "./rate-limit";

export type CodeRow = {
  user_id: string;
  code_hash: string;
  expires_at: string;
};

export type CodeStore = {
  /** Burn the student's unused codes, then save this one. */
  replaceCode(row: CodeRow, nowIso: string): Promise<void>;
};

/** The signed-in student's id for a Supabase access token, else null. */
export type UserLookup = (accessToken: string) => Promise<string | null>;

/** 32 symbols with no look-alikes (no 0/O, 1/I). */
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_TTL_MS = 10 * 60_000;
const CODE_LENGTH = 8;
const BEARER = /^bearer ([\x21-\x7e]+)$/i;
// No fields: the request is the session itself.
const EmptyBody = z.strictObject({});

/** 8 characters; 256 is a multiple of 32, so each byte maps without bias. */
export function generateCode(bytes: Uint8Array): string {
  return Array.from(
    bytes.slice(0, CODE_LENGTH),
    (b) => CODE_ALPHABET[b % CODE_ALPHABET.length],
  ).join("");
}

async function bodyIsEmpty(req: Request): Promise<boolean> {
  const text = await req.text();
  if (text.trim() === "") return true;
  try {
    return EmptyBody.safeParse(JSON.parse(text)).success;
  } catch {
    return false;
  }
}

export const makePairingCodeRoute =
  ({
    store,
    lookupUser,
    limiter,
    now = Date.now,
    random = (n: number) => new Uint8Array(randomBytes(n)),
  }: {
    store: CodeStore;
    lookupUser: UserLookup;
    limiter: { check(key: string): Response | null };
    now?: () => number;
    random?: (n: number) => Uint8Array;
  }) =>
  async (req: Request): Promise<Response> => {
    try {
      const token = BEARER.exec(req.headers.get("authorization") ?? "")?.[1];
      if (!token) return unauthorized();
      const userId = await lookupUser(token);
      if (!userId) return unauthorized();
      const limited = limiter.check(userId);
      if (limited) return limited;
      if (!(await bodyIsEmpty(req)))
        return Response.json({ error: "invalid_request" }, { status: 400 });

      const code = generateCode(random(CODE_LENGTH));
      const t = now();
      const expires_at = new Date(t + CODE_TTL_MS).toISOString();
      await store.replaceCode(
        { user_id: userId, code_hash: hashDeviceToken(code), expires_at },
        new Date(t).toISOString(),
      );
      return Response.json(
        { code, expires_at },
        { headers: { "cache-control": "no-store" } },
      );
    } catch {
      return Response.json({ error: "internal_error" }, { status: 500 });
    }
  };

// 5 codes a minute per student is plenty for a person and stops a loop.
export const pairingCodeRoute = makePairingCodeRoute({
  store: codeStore,
  lookupUser: supabaseUser,
  limiter: createRateLimiter({ limit: 5 }),
});
