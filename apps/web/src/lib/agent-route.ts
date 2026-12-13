// FR-ONB-3 wrapper for every /api/agent/v1 route (except /pair):
// 401 (device token) -> 429 (per device) -> 400 (JSON, then Zod) -> handler.
// Nothing is logged here: no token, email or body ever reaches a log (A09).
import { authenticateDevice, type DeviceStore } from "./agent-auth";
import { deviceStore } from "./device-store";
import { fieldErrors } from "./profile-form";
import { createRateLimiter } from "./rate-limit";

/** The slice of a Zod schema the wrapper needs (web has no direct zod dep). */
type Schema<T> = {
  safeParse(data: unknown):
    | { success: true; data: T }
    | {
        success: false;
        error: {
          issues: readonly { path: readonly PropertyKey[]; message: string }[];
        };
      };
};

export type AgentArgs<B, C> = {
  user_id: string;
  device_id: string;
  body: B;
  req: Request;
  ctx: C;
};

export const makeWithDevice =
  ({
    limiter,
    ...store
  }: DeviceStore & { limiter: { check(key: string): Response | null } }) =>
  <B = undefined, C = unknown>(
    opts: { body?: Schema<B> },
    handler: (args: AgentArgs<B, C>) => Promise<Response>,
  ) =>
  async (req: Request, ctx?: C): Promise<Response> => {
    try {
      const device = await authenticateDevice(req, store);
      if (device instanceof Response) return device;
      const limited = limiter.check(device.device_id);
      if (limited) return limited;
      let body = undefined as B;
      if (opts.body) {
        let json: unknown;
        try {
          json = await req.json();
        } catch {
          return Response.json({ error: "invalid_json" }, { status: 400 });
        }
        const result = opts.body.safeParse(json);
        if (!result.success)
          return Response.json(
            {
              error: "invalid_request",
              field_errors: fieldErrors(result.error.issues),
            },
            { status: 400 },
          );
        body = result.data;
      }
      return await handler({ ...device, body, req, ctx: ctx as C });
    } catch {
      // Deliberately silent and generic: the error may carry user data.
      return Response.json({ error: "internal_error" }, { status: 500 });
    }
  };

/** Production wrapper: service-role device lookup, 60 requests/min/device. */
export const withDevice = makeWithDevice({
  ...deviceStore,
  limiter: createRateLimiter(),
});
