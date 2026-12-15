// FR-ONB-3 where the pairing screen gets codes and devices, as an interface so
// the screen can be tested with a fake. The Supabase version is in lib/supabase.
export type DevicesLoaded =
  | { kind: "signed-out" }
  | { kind: "error" }
  | { kind: "ok"; devices: unknown[] };

export type NewCode =
  | { kind: "ok"; code: string; expiresAt: string }
  | { kind: "signed-out" }
  | { kind: "rate-limited" }
  | { kind: "error" };

export type PairingScreenStore = {
  devices(): Promise<DevicesLoaded>;
  newCode(): Promise<NewCode>;
  /** ok also when the device was already revoked. */
  revoke(deviceId: string): Promise<"ok" | "error">;
};
