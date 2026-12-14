// FR-ONB-3 POST /api/pairing-codes. Red-test stub.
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

export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_TTL_MS = 10 * 60_000;

export function generateCode(bytes: Uint8Array): string {
  void bytes;
  return "";
}

export const makePairingCodeRoute =
  (deps: {
    store: CodeStore;
    lookupUser: UserLookup;
    limiter: { check(key: string): Response | null };
    now?: () => number;
    random?: (n: number) => Uint8Array;
  }) =>
  async (req: Request): Promise<Response> => {
    void deps;
    void req;
    return Response.json({ error: "internal_error" }, { status: 500 });
  };
