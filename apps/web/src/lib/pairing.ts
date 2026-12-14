// FR-ONB-3 the pairing screen. Red-test stub: every function returns a wrong
// value until the implementation lands.
import { z } from "zod";

/** The reply from POST /api/pairing-codes. */
export const PairingCodeResponse = z.strictObject({
  code: z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/),
  expires_at: z.iso.datetime({ offset: true }),
});

export const DeviceRow = z.object({
  id: z.string(),
  name: z.string().nullable(),
  created_at: z.string(),
  last_seen_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
});

export type DeviceItem = {
  id: string;
  name: string;
  revoked: boolean;
  /** "Last seen Dec 3", "Never connected" or "Revoked Dec 4". */
  detail: string;
};

export type Countdown = { expired: boolean; text: string };

export const PAIRING_MESSAGES = {
  notSetUp:
    "Sign-in isn't set up on this server yet, so pairing can't work here.",
  loadFailed: "Couldn't load your laptops. Check your connection.",
  codeFailed: "Couldn't make a code. Check your connection and try again.",
  rateLimited: "Too many codes in a row. Wait a minute, then try again.",
  revokeFailed: "Couldn't revoke that laptop. Try again.",
  expired: "This code expired. Get a new one.",
  noDevices: "No laptops paired yet.",
  revokeWarning:
    "It stops working right away. To use it again, pair it with a new code.",
} as const;

export function buildDevices(rows: readonly unknown[]): DeviceItem[] {
  void rows;
  return [];
}

export function countdown(expiresAt: string, nowMs: number): Countdown {
  void expiresAt;
  void nowMs;
  return { expired: true, text: "" };
}

export function pairCommand(code: string, origin: string): string {
  void code;
  void origin;
  return "";
}
