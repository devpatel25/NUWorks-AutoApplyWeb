// FR-ONB-3 pairing screen rules: the device list, the code countdown and the
// command to run on the laptop.
import { describe, expect, test } from "vitest";
import {
  PairingCodeResponse,
  buildDevices,
  countdown,
  pairCommand,
} from "../src/lib/pairing";

const device = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `Laptop ${id}`,
  created_at: "2026-12-01T15:00:00Z",
  last_seen_at: null,
  revoked_at: null,
  ...over,
});

describe("FR-ONB-3 buildDevices", () => {
  test("FR-ONB-3 active laptops first, newest first, with plain details", () => {
    const items = buildDevices([
      device("old", { created_at: "2026-11-01T15:00:00Z" }),
      device("gone", {
        created_at: "2026-12-05T15:00:00Z",
        revoked_at: "2026-12-06T15:00:00Z",
      }),
      device("new", {
        created_at: "2026-12-04T15:00:00Z",
        // Dec 3, 10 pm in Boston.
        last_seen_at: "2026-12-04T03:00:00Z",
      }),
    ]);
    expect(items).toEqual([
      {
        id: "new",
        name: "Laptop new",
        revoked: false,
        detail: "Last seen Dec 3",
      },
      {
        id: "old",
        name: "Laptop old",
        revoked: false,
        detail: "Never connected",
      },
      {
        id: "gone",
        name: "Laptop gone",
        revoked: true,
        detail: "Revoked Dec 6",
      },
    ]);
  });

  test("FR-ONB-3 a laptop with no name gets a plain one; bad rows are left out", () => {
    const items = buildDevices([device("a", { name: null }), { id: "bad" }]);
    expect(items.map((d) => d.name)).toEqual(["Unnamed laptop"]);
  });
});

describe("FR-ONB-3 countdown", () => {
  const expires = "2026-12-13T15:10:00.000Z";
  const at = (iso: string) => countdown(expires, Date.parse(iso));

  test("FR-ONB-3 minutes and seconds left, rounded up", () => {
    expect(at("2026-12-13T15:00:00.000Z")).toEqual({
      expired: false,
      text: "10:00",
    });
    expect(at("2026-12-13T15:08:55.500Z")).toEqual({
      expired: false,
      text: "1:05",
    });
    expect(at("2026-12-13T15:09:59.900Z")).toEqual({
      expired: false,
      text: "0:01",
    });
  });

  test("FR-ONB-3 at or after expiry it's expired", () => {
    expect(at("2026-12-13T15:10:00.000Z")).toEqual({
      expired: true,
      text: "0:00",
    });
    expect(at("2026-12-13T16:00:00.000Z").expired).toBe(true);
    expect(countdown("not a date", 0).expired).toBe(true);
  });
});

describe("FR-ONB-3 pairCommand", () => {
  test("FR-ONB-3 the agent's pair command with this site's address", () => {
    expect(pairCommand("ABCD2345", "https://nuworks.example.app")).toBe(
      "uv run agent pair --api-url https://nuworks.example.app ABCD2345",
    );
  });
});

describe("FR-ONB-3 PairingCodeResponse", () => {
  test("FR-ONB-3 only 8 characters from the code alphabet", () => {
    const ok = { code: "ABCD2345", expires_at: "2026-12-13T15:10:00.000Z" };
    expect(PairingCodeResponse.safeParse(ok).success).toBe(true);
    for (const code of ["ABCD234", "abcd2345", "ABCD2340", "ABCDO345"]) {
      expect(PairingCodeResponse.safeParse({ ...ok, code }).success).toBe(
        false,
      );
    }
    expect(PairingCodeResponse.safeParse({ ...ok, extra: 1 }).success).toBe(
      false,
    );
  });
});
