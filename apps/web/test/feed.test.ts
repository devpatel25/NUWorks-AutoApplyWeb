// FR-APR-2 feed rules: tabs, order, card actions and safe links.
import { describe, expect, test } from "vitest";
import {
  actionMove,
  applyMove,
  buildFeed,
  formatDeadline,
  safeNuworksUrl,
} from "../src/lib/feed";
import { URL_A, app, job } from "./feed-fixtures";

const NOW = new Date("2026-12-13T12:00:00Z");

describe("FR-APR-2 buildFeed tabs", () => {
  test("FR-APR-2 new matches go to the New tab, skipped ones to Skipped", () => {
    const feed = buildFeed(
      [job("j1"), job("j2")],
      [app("a1", "j1"), app("a2", "j2", "skipped")],
      NOW,
    );
    expect(feed.fresh.map((c) => c.applicationId)).toEqual(["a1"]);
    expect(feed.skipped.map((c) => c.applicationId)).toEqual(["a2"]);
  });

  test("FR-APR-2 other statuses are not on the feed", () => {
    const statuses = [
      "tailoring",
      "pending_approval",
      "approved",
      "submitted",
      "failed",
      "expired",
    ];
    const feed = buildFeed(
      statuses.map((_, i) => job(`j${i}`)),
      statuses.map((s, i) => app(`a${i}`, `j${i}`, s)),
      NOW,
    );
    expect(feed).toEqual({ fresh: [], skipped: [] });
  });

  test("FR-APR-2 rows that don't parse, or have no job, are left out", () => {
    const feed = buildFeed(
      [job("j1"), job("j2", { score: 150 }), { id: "j3" }],
      [
        app("a1", "j1"),
        app("a2", "j2"),
        app("a3", "j3"),
        app("a4", "missing"),
        { id: "a5" },
      ],
      NOW,
    );
    expect(feed.fresh.map((c) => c.applicationId)).toEqual(["a1"]);
  });
});

describe("FR-APR-2 buildFeed order", () => {
  test("FR-APR-2 highest score first, then the nearest deadline, then title", () => {
    const feed = buildFeed(
      [
        job("low", { score: 20 }),
        job("late", { score: 80, deadline: "2099-12-30T00:00:00Z" }),
        job("none", { score: 80, deadline: null }),
        job("soon", { score: 80, deadline: "2099-12-01T00:00:00Z" }),
        job("top", { score: 95 }),
      ],
      ["low", "late", "none", "soon", "top"].map((j) => app(`a-${j}`, j)),
      NOW,
    );
    expect(feed.fresh.map((c) => c.applicationId)).toEqual([
      "a-top",
      "a-soon",
      "a-late",
      "a-none",
      "a-low",
    ]);
  });

  test("FR-APR-2 a score of 0 still shows: the score never hides a job", () => {
    const feed = buildFeed(
      [job("j1", { score: 0, matched_terms: null })],
      [app("a1", "j1")],
      NOW,
    );
    expect(feed.fresh).toHaveLength(1);
    expect(feed.fresh[0]?.matchedTerms).toEqual([]);
  });
});

describe("FR-APR-2 card actions", () => {
  test("FR-APR-2 a new match can be tailored or skipped", () => {
    const [card] = buildFeed([job("j1")], [app("a1", "j1")], NOW).fresh;
    expect(card).toMatchObject({
      canTailor: true,
      canSkip: true,
      canRestore: false,
      deadlinePassed: false,
      nuworksUrl: URL_A,
      title: "Job j1",
      employer: "Fictional Robotics Inc",
      location: "Boston, MA",
      score: 50,
      matchedTerms: ["Python", "SQL"],
    });
  });

  test("FR-TLR-10 a manual-only posting can't be tailored, only skipped", () => {
    const [card] = buildFeed(
      [
        job("j1", {
          manual_reason: "Needs a writing sample NUworks can't take",
        }),
      ],
      [app("a1", "j1")],
      NOW,
    ).fresh;
    expect(card).toMatchObject({
      canTailor: false,
      canSkip: true,
      manualReason: "Needs a writing sample NUworks can't take",
    });
  });

  test("FR-APR-2 a new match past its deadline can't be tailored, only skipped, and says why", () => {
    const [card] = buildFeed(
      [job("j1", { deadline: "2026-12-01T00:00:00Z" })],
      [app("a1", "j1")],
      NOW,
    ).fresh;
    expect(card).toMatchObject({
      canTailor: false,
      canSkip: true,
      deadlinePassed: true,
    });
    expect(card?.blockedReason).toMatch(/can't be applied to any more/i);
  });

  test("FR-APR-2 the deadline day itself can still be tailored", () => {
    const [card] = buildFeed(
      [job("j1", { deadline: NOW.toISOString() })],
      [app("a1", "j1")],
      NOW,
    ).fresh;
    expect(card).toMatchObject({ canTailor: true, blockedReason: null });
  });

  test("FR-TLR-10 a manual posting with an unsafe link says it has no link", () => {
    const [card] = buildFeed(
      [
        job("j1", {
          manual_reason: "Needs a portfolio",
          url: "https://example.com/x",
        }),
      ],
      [app("a1", "j1")],
      NOW,
    ).fresh;
    expect(card).toMatchObject({ nuworksUrl: null, canTailor: false });
    expect(card?.blockedReason).toMatch(/no valid link/i);
  });

  test("FR-APR-2 a skipped job past its deadline says it can't be restored", () => {
    const [card] = buildFeed(
      [job("j1", { deadline: "2026-12-01T00:00:00Z" })],
      [app("a1", "j1", "skipped")],
      NOW,
    ).skipped;
    expect(card?.blockedReason).toMatch(/can't be restored/i);
  });

  test("FR-APR-2 a normal card has no blocked reason", () => {
    const [card] = buildFeed([job("j1")], [app("a1", "j1")], NOW).fresh;
    expect(card?.blockedReason).toBeNull();
  });

  test("FR-APR-2 a skipped job can be restored before its deadline", () => {
    const [card] = buildFeed(
      [job("j1")],
      [app("a1", "j1", "skipped")],
      NOW,
    ).skipped;
    expect(card).toMatchObject({
      canRestore: true,
      canTailor: false,
      canSkip: false,
    });
  });

  test("FR-APR-2 a skipped job can't be restored after its deadline", () => {
    const [card] = buildFeed(
      [job("j1", { deadline: "2026-12-01T00:00:00Z" })],
      [app("a1", "j1", "skipped")],
      NOW,
    ).skipped;
    expect(card).toMatchObject({ canRestore: false, deadlinePassed: true });
  });

  test("FR-APR-2 a job with no deadline can always be restored", () => {
    const [card] = buildFeed(
      [job("j1", { deadline: null })],
      [app("a1", "j1", "skipped")],
      NOW,
    ).skipped;
    expect(card?.canRestore).toBe(true);
  });

  test.each([
    ["tailor", "new_match", "tailoring"],
    ["skip", "new_match", "skipped"],
    ["restore", "skipped", "new_match"],
  ] as const)("FR-APR-2 %s moves %s to %s", (action, from, to) => {
    expect(actionMove(action)).toEqual({ from, to });
  });
});

describe("FR-APR-2 formatDeadline", () => {
  test("FR-APR-2 shows the day in Boston time", () => {
    expect(formatDeadline("2026-12-20T17:00:00Z")).toBe("Deadline Dec 20");
    // 03:00 UTC on Dec 21 is still Dec 20 in Boston.
    expect(formatDeadline("2026-12-21T03:00:00Z")).toBe("Deadline Dec 20");
  });
  test("FR-APR-2 no deadline, or a broken one, says so", () => {
    expect(formatDeadline(null)).toBe("No deadline");
    expect(formatDeadline("not a date")).toBe("No deadline");
  });
});

describe("FR-APR-2 safeNuworksUrl", () => {
  test("FR-APR-2 keeps links on NUworks' host", () => {
    expect(safeNuworksUrl(URL_A)).toBe(URL_A);
  });
  test.each([
    "http://northeastern-csm.symplicity.com/x",
    "https://northeastern-csm.symplicity.com.evil.com/x",
    "https://evil.com/?https://northeastern-csm.symplicity.com/",
    "javascript:alert(1)",
    "",
  ])("FR-APR-2 drops %j", (url) => {
    expect(safeNuworksUrl(url)).toBeNull();
  });
  test("FR-APR-2 a card with a bad link has no link", () => {
    const [card] = buildFeed(
      [job("j1", { url: "https://evil.com/x" })],
      [app("a1", "j1")],
      NOW,
    ).fresh;
    expect(card?.nuworksUrl).toBeNull();
  });
});

describe("FR-APR-2 applyMove", () => {
  test("FR-APR-2 changes only that application's status", () => {
    const rows = [app("a1", "j1"), app("a2", "j2"), { junk: true }];
    expect(applyMove(rows, "a2", "skipped")).toEqual([
      app("a1", "j1"),
      app("a2", "j2", "skipped"),
      { junk: true },
    ]);
    expect(rows[1]).toEqual(app("a2", "j2"));
  });
});
