// Test double for D1's withDevice wrapper (src/lib/agent-route.ts, FR-ONB-3).
// Mirrors its order: 401 -> 400 (JSON, then Zod) -> handler. Rate limit is D1's own test.
export const USER_A = "11111111-1111-4111-8111-111111111111";
export const USER_B = "22222222-2222-4222-8222-222222222222";
export const TOKENS = { "token-a": USER_A, "token-b": USER_B } as const;

type Issue = { path: readonly PropertyKey[]; message: string };
type Schema<T> = {
  safeParse(
    d: unknown,
  ):
    { success: true; data: T } | { success: false; error: { issues: Issue[] } };
};

export const fakeWithDevice =
  <B = undefined, C = unknown>(
    opts: { body?: Schema<B> },
    handler: (a: {
      user_id: string;
      device_id: string;
      body: B;
      req: Request;
      ctx: C;
    }) => Promise<Response>,
  ) =>
  async (req: Request, ctx?: C): Promise<Response> => {
    const token = /^bearer (.+)$/i.exec(
      req.headers.get("authorization") ?? "",
    )?.[1];
    const user_id = token ? TOKENS[token as keyof typeof TOKENS] : undefined;
    if (!user_id)
      return Response.json({ error: "unauthorized" }, { status: 401 });
    let body = undefined as B;
    if (opts.body) {
      let json: unknown;
      try {
        json = await req.json();
      } catch {
        return Response.json({ error: "invalid_json" }, { status: 400 });
      }
      const r = opts.body.safeParse(json);
      if (!r.success)
        return Response.json(
          {
            error: "invalid_request",
            field_errors: Object.fromEntries(
              r.error.issues.map((i) => [i.path.join("."), i.message]),
            ),
          },
          { status: 400 },
        );
      body = r.data;
    }
    return handler({ user_id, device_id: "dev-1", body, req, ctx: ctx as C });
  };

export const auth = (
  token: string | null = "token-a",
): Record<string, string> =>
  token ? { authorization: `Bearer ${token}` } : {};
