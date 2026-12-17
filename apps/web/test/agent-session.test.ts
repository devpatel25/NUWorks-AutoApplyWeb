// FR-AGT-2 pure helpers for the "NUworks session expired" banner (AC1, AC6).
import { describe, expect, test } from "vitest";
import {
  BANNER_TEXT,
  LOGIN_BUTTON_LABEL,
  PAIR_EXPLAINER,
  isAgentOnline,
  loginRequestMessage,
  pairInstallSteps,
  sessionExpired,
} from "../src/lib/agent-session";
import { pairCommand } from "../src/lib/pairing";

const NOW = new Date("2026-12-16T12:00:00.000Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

describe("FR-AGT-2 isAgentOnline", () => {
  test("FR-AGT-2 2m59s old is online", () => {
    expect(isAgentOnline(ago(179_000), NOW)).toBe(true);
  });
  test("FR-AGT-2 3m01s old is offline", () => {
    expect(isAgentOnline(ago(181_000), NOW)).toBe(false);
  });
  test("FR-AGT-2 null and invalid input are offline", () => {
    expect(isAgentOnline(null, NOW)).toBe(false);
    expect(isAgentOnline("not a date", NOW)).toBe(false);
  });
});

describe("FR-AGT-2 sessionExpired", () => {
  test("FR-AGT-2 only an expired heartbeat counts", () => {
    expect(
      sessionExpired({ createdAt: ago(0), nuworksSession: "expired" }),
    ).toBe(true);
    expect(sessionExpired({ createdAt: ago(0), nuworksSession: "ok" })).toBe(
      false,
    );
    expect(sessionExpired(null)).toBe(false);
  });
});

describe("FR-AGT-2 copy", () => {
  test("FR-AGT-2 message depends on whether the agent is online", () => {
    expect(loginRequestMessage(true)).toBe(
      "Login window opened on your laptop. Finish SSO and Duo there.",
    );
    expect(loginRequestMessage(false)).toBe(
      "Your laptop agent is offline. Open your laptop; the login window appears when it wakes.",
    );
  });
  test("FR-AGT-2 banner text and button label are fixed", () => {
    expect(BANNER_TEXT).toBe(
      "Your NUworks session expired. Please log in again.",
    );
    expect(LOGIN_BUTTON_LABEL).toBe("Log in to NUworks (opens on your laptop)");
  });
  test("FR-ONB-3 three install steps and an explainer", () => {
    expect(pairInstallSteps).toHaveLength(3);
    expect(pairInstallSteps[0]).toMatch(/uv/i);
    expect(pairInstallSteps[2]).toContain("cd agent");
    expect(PAIR_EXPLAINER).toMatch(/log.*in.*NUworks/i);
    expect(PAIR_EXPLAINER).toMatch(/background/i);
  });
  test("FR-ONB-3 pairCommand is the uv run command", () => {
    expect(pairCommand("ABCD2345", "https://x.app")).toBe(
      "uv run agent pair --api-url https://x.app ABCD2345",
    );
  });
});
