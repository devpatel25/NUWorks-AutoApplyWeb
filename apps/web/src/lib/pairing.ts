// FR-ONB-3 the pairing screen: the device list, the code countdown and the
// command to run on the laptop. Pure functions, so the screen only shows them.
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

const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "America/New_York",
});

function time(iso: string | null): number | null {
  if (iso === null) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

function detail(row: z.infer<typeof DeviceRow>): string {
  const revoked = time(row.revoked_at);
  if (revoked !== null) return `Revoked ${DAY.format(revoked)}`;
  const seen = time(row.last_seen_at);
  return seen === null ? "Never connected" : `Last seen ${DAY.format(seen)}`;
}

/** Active laptops first, then newest first. Bad rows are left out. */
export function buildDevices(rows: readonly unknown[]): DeviceItem[] {
  return rows
    .flatMap((row) => {
      const parsed = DeviceRow.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    })
    .sort(
      (a, b) =>
        Number(a.revoked_at !== null) - Number(b.revoked_at !== null) ||
        (time(b.created_at) ?? 0) - (time(a.created_at) ?? 0),
    )
    .map((row) => ({
      id: row.id,
      name: row.name ?? "Unnamed laptop",
      revoked: row.revoked_at !== null,
      detail: detail(row),
    }));
}

/** "9:58" left, rounded up to the second; expired at or after expiresAt. */
export function countdown(expiresAt: string, nowMs: number): Countdown {
  const end = time(expiresAt);
  const left = end === null ? 0 : Math.ceil((end - nowMs) / 1000);
  if (left <= 0) return { expired: true, text: "0:00" };
  const seconds = String(left % 60).padStart(2, "0");
  return { expired: false, text: `${Math.floor(left / 60)}:${seconds}` };
}

/** What the student types on the laptop (agent/src/nuworks_agent/cli.py). */
export function pairCommand(code: string, origin: string): string {
  return `uv run agent pair --api-url ${origin} ${code}`;
}
