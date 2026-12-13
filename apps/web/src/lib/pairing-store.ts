// FR-ONB-3 service-role pairing store. pairing_codes and devices have no
// grants for students or the agent JWT. Server only; never log arguments.
import { rest } from "./device-store";

export type PairingStore = {
  /** Atomically burn an unused, unexpired code; its user_id, else null. */
  claimCode(codeHash: string, nowIso: string): Promise<string | null>;
  createDevice(row: {
    user_id: string;
    name: string;
    token_hash: string;
  }): Promise<string>;
};

export const pairingStore: PairingStore = {
  // One PATCH ... returning: two racing requests cannot both match the row.
  async claimCode(codeHash, nowIso) {
    const res = await rest(
      `pairing_codes?select=user_id&code_hash=eq.${encodeURIComponent(codeHash)}` +
        `&used_at=is.null&expires_at=gt.${encodeURIComponent(nowIso)}`,
      {
        method: "PATCH",
        headers: { prefer: "return=representation" },
        body: JSON.stringify({ used_at: nowIso }),
      },
    );
    const rows = (await res.json()) as { user_id: string }[];
    return rows[0]?.user_id ?? null;
  },
  async createDevice(row) {
    const res = await rest("devices?select=id", {
      method: "POST",
      headers: { prefer: "return=representation" },
      body: JSON.stringify(row),
    });
    const rows = (await res.json()) as { id: string }[];
    const id = rows[0]?.id;
    if (!id) throw new Error("device insert returned no row");
    return id;
  },
};
