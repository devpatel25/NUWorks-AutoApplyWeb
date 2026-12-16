// FR-AGT-6 / FR-AGT-2 what the feed says about the student's laptop: paired or
// not, online or not, when it last checked NUworks, and whether the NUworks
// login ran out.
import { describe, expect, test } from "vitest";
import {
  LAPTOP_MESSAGES,
  laptopStatus,
  timeAgo,
} from "../src/lib/laptop-status";

const NOW = new Date("2026-12-15T22:00:00Z");
const minutesAgo = (m: number) =>
  new Date(NOW.getTime() - m * 60_000).toISOString();
const ACTIVE = { id: "dev1", revoked_at: null };
const beat = (
  createdMinutesAgo: number,
  detail: Record<string, unknown> = {
    last_scrape_at: minutesAgo(createdMinutesAgo),
    version: "0.1.0",
    nuworks_session: "ok",
  },
) => ({
  device_id: "dev1",
  created_at: minutesAgo(createdMinutesAgo),
  detail,
});
const input = (over: Partial<Parameters<typeof laptopStatus>[0]> = {}) => ({
  devices: [ACTIVE],
  heartbeat: beat(5),
  checkIntervalMin: 30,
  ...over,
});

describe("FR-AGT-6 timeAgo", () => {
  test.each([
    [0.5, "just now"],
    [1, "1 min ago"],
    [59, "59 min ago"],
    [60, "1 h ago"],
    [23 * 60 + 59, "23 h ago"],
    [24 * 60, "on Dec 14"],
  ])("FR-AGT-6 %d minutes ago is %j", (m, text) => {
    expect(timeAgo(minutesAgo(m), NOW)).toBe(text);
  });

  test("FR-AGT-6 a time a little in the future (clock drift) is just now", () => {
    expect(timeAgo(minutesAgo(-2), NOW)).toBe("just now");
  });
});

describe("FR-AGT-6 laptopStatus", () => {
  test("FR-AGT-6 no paired laptop points to pairing", () => {
    for (const devices of [[], [{ id: "dev1", revoked_at: minutesAgo(10) }]]) {
      expect(laptopStatus(input({ devices, heartbeat: null }), NOW)).toEqual({
        kind: "unpaired",
        tone: "warn",
        text: LAPTOP_MESSAGES.unpaired,
        link: { href: "/pair", label: "Pair your laptop" },
      });
    }
  });

  test("FR-AGT-6 paired but never checked in says how to start it", () => {
    expect(laptopStatus(input({ heartbeat: null }), NOW)).toEqual({
      kind: "waiting",
      tone: "warn",
      text: LAPTOP_MESSAGES.waiting,
      command: "agent run",
    });
  });

  test("FR-AGT-6 the first check can take a while, so waiting doesn't claim it isn't running", () => {
    expect(laptopStatus(input({ heartbeat: null }), NOW).text).toBe(
      "Your laptop is paired but hasn't checked in yet. Its first check can take a while. If it isn't running, run this on your laptop:",
    );
  });

  test("FR-AGT-6 a recent check-in is online, with when it last checked NUworks", () => {
    expect(laptopStatus(input(), NOW)).toEqual({
      kind: "online",
      tone: "ok",
      text: "Laptop online. Last checked NUworks 5 min ago.",
    });
  });

  test("FR-AGT-6 online before its first finished check says so", () => {
    const status = laptopStatus(
      input({
        heartbeat: beat(5, {
          last_scrape_at: null,
          version: "0.1.0",
          nuworks_session: "ok",
        }),
      }),
      NOW,
    );
    expect(status.text).toBe(LAPTOP_MESSAGES.onlineNoCheck);
  });

  test("FR-AGT-6 online lasts two check intervals plus 5 minutes", () => {
    expect(laptopStatus(input({ heartbeat: beat(65) }), NOW).kind).toBe(
      "online",
    );
    expect(laptopStatus(input({ heartbeat: beat(66) }), NOW)).toEqual({
      kind: "offline",
      tone: "warn",
      text: "Laptop offline. Last seen 1 h ago. To start it again, run this on your laptop:",
      command: "agent run",
    });
  });

  test("FR-AGT-6 the window follows the saved check interval", () => {
    const s = (m: number) =>
      laptopStatus(input({ heartbeat: beat(m), checkIntervalMin: 120 }), NOW);
    expect(s(245).kind).toBe("online");
    expect(s(246).kind).toBe("offline");
  });

  test.each([[null], [0], [-5], ["30"], [1.5]])(
    "FR-AGT-6 an unusable interval %j uses 30 minutes",
    (checkIntervalMin) => {
      const s = (m: number) =>
        laptopStatus(input({ heartbeat: beat(m), checkIntervalMin }), NOW);
      expect(s(65).kind).toBe("online");
      expect(s(66).kind).toBe("offline");
    },
  );

  test("FR-AGT-2 an expired NUworks login asks the student to log in again", () => {
    const expired = beat(3, {
      last_scrape_at: minutesAgo(200),
      version: "0.1.0",
      nuworks_session: "expired",
    });
    expect(laptopStatus(input({ heartbeat: expired }), NOW)).toEqual({
      kind: "login",
      tone: "warn",
      text: LAPTOP_MESSAGES.login,
      command: "agent login",
    });
  });

  test("FR-AGT-2 an old expired check-in still asks for the login", () => {
    const expired = beat(600, {
      last_scrape_at: null,
      version: "0.1.0",
      nuworks_session: "expired",
    });
    expect(laptopStatus(input({ heartbeat: expired }), NOW)).toEqual({
      kind: "login",
      tone: "warn",
      text: "Your NUworks login on your laptop ran out, and the laptop stopped checking. Log in again, then start it, by running these on your laptop:",
      command: "agent login\nagent run",
    });
  });

  test("FR-AGT-6 an unreadable check-in counts as not checked in", () => {
    for (const heartbeat of [
      { created_at: "not a date", detail: {} },
      { created_at: minutesAgo(5), detail: "nope" },
      "nope",
    ]) {
      expect(laptopStatus(input({ heartbeat }), NOW).kind).toBe("waiting");
    }
  });

  test("FR-AGT-6 a bad last-check time is treated as no finished check", () => {
    const status = laptopStatus(
      input({
        heartbeat: beat(5, { last_scrape_at: "soon", nuworks_session: "ok" }),
      }),
      NOW,
    );
    expect(status.text).toBe(LAPTOP_MESSAGES.onlineNoCheck);
  });
});
