// FR-ONB-3 / A07: map `Authorization: Bearer <device token>` to the device's
// student. Only sha256(token) reaches the store; user_id comes from the
// devices row, never from the request.
import { createHash } from "node:crypto";

export type DeviceRow = {
  id: string;
  user_id: string;
  revoked_at: string | null;
};

export type DeviceStore = {
  lookup(tokenHash: string): Promise<DeviceRow | null>;
  /** Best effort: set last_seen_at. Failure never blocks auth. */
  touch?(deviceId: string): Promise<void>;
};

export type Device = { user_id: string; device_id: string };

// ponytail: plain SHA-256, no salt or slow hash. Tokens are >= 32 random
// bytes, so brute force is out of reach and the hash is an exact-match key.
export const hashDeviceToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

// One space, then visible ASCII with no spaces. Scheme is case-insensitive.
const BEARER = /^bearer ([\x21-\x7e]+)$/i;

// Same body for missing, malformed, unknown and revoked: no oracle.
export const unauthorized = (): Response =>
  Response.json({ error: "unauthorized" }, { status: 401 });

export const authenticateDevice = async (
  req: Request,
  store: DeviceStore,
): Promise<Device | Response> => {
  const token = BEARER.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return unauthorized();
  const row = await store.lookup(hashDeviceToken(token));
  if (!row || row.revoked_at !== null) return unauthorized();
  try {
    await store.touch?.(row.id);
  } catch {
    // last_seen_at is cosmetic; auth already succeeded.
  }
  return { user_id: row.user_id, device_id: row.id };
};
