// @vitest-environment jsdom
// FR-AGT-2 expired-session banner and dialog, with a fake store (AC2-AC5).
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SessionStatus } from "../src/components/session-status";
import {
  BANNER_TEXT,
  LOGIN_BUTTON_LABEL,
  loginRequestMessage,
} from "../src/lib/agent-session";
import type {
  AgentSessionLoaded,
  AgentSessionStore,
} from "../src/lib/agent-session-store";

const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const beat = (
  ageMs: number,
  nuworksSession: "ok" | "expired",
): AgentSessionLoaded => ({
  kind: "ok",
  latest: { createdAt: new Date(NOW - ageMs).toISOString(), nuworksSession },
});

function fakeStore(loaded: AgentSessionLoaded, login: "ok" | "error" = "ok") {
  return {
    load: vi.fn(async () => loaded),
    requestLogin: vi.fn(async () => login),
  } satisfies AgentSessionStore;
}
const flush = () => act(async () => {});
async function show(store: AgentSessionStore | null) {
  render(<SessionStatus store={store} />);
  await flush();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("FR-AGT-2 visibility", () => {
  test.each([
    [
      "ok heartbeat",
      {
        kind: "ok",
        latest: {
          createdAt: new Date(NOW).toISOString(),
          nuworksSession: "ok",
        },
      },
    ],
    ["no heartbeat row", { kind: "ok", latest: null }],
    ["read error", { kind: "error", latest: null }],
    ["signed out", { kind: "signed-out", latest: null }],
  ] as [string, AgentSessionLoaded][])(
    "FR-AGT-2 nothing shown for %s",
    async (_n, loaded) => {
      await show(fakeStore(loaded));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );

  test("FR-AGT-2 no store shows nothing", async () => {
    await show(null);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("FR-AGT-2 a rejected load shows nothing", async () => {
    const store = fakeStore(beat(0, "expired"));
    store.load.mockRejectedValue(new Error("boom"));
    await show(store);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("FR-AGT-2 expired shows the banner and the dialog", async () => {
    await show(fakeStore(beat(0, "expired")));
    expect(screen.getByRole("alert").textContent).toContain(BANNER_TEXT);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("FR-AGT-2 log in request", () => {
  async function closeDialog() {
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await flush();
  }

  test("FR-AGT-2 online: stores the request once and says the window opened", async () => {
    const store = fakeStore(beat(60_000, "expired"));
    await show(store);
    await closeDialog();
    fireEvent.click(screen.getByRole("button", { name: LOGIN_BUTTON_LABEL }));
    await flush();
    expect(store.requestLogin).toHaveBeenCalledTimes(1);
    expect(screen.getByText(loginRequestMessage(true))).toBeTruthy();
  });

  test("FR-AGT-2 offline: stores the request and says the agent is offline", async () => {
    const store = fakeStore(beat(10 * 60_000, "expired"));
    await show(store);
    await closeDialog();
    fireEvent.click(screen.getByRole("button", { name: LOGIN_BUTTON_LABEL }));
    await flush();
    expect(store.requestLogin).toHaveBeenCalledTimes(1);
    expect(screen.getByText(loginRequestMessage(false))).toBeTruthy();
  });

  test("FR-AGT-2 a failed request shows a generic failure, not a crash", async () => {
    const store = fakeStore(beat(0, "expired"), "error");
    await show(store);
    await closeDialog();
    fireEvent.click(screen.getByRole("button", { name: LOGIN_BUTTON_LABEL }));
    await flush();
    expect(screen.queryByText(loginRequestMessage(true))).toBeNull();
    expect(screen.getByText(/couldn.t|could not|failed/i)).toBeTruthy();
  });
});

describe("FR-AGT-2 re-poll", () => {
  test("FR-AGT-2 banner disappears once a later heartbeat says ok", async () => {
    const store = fakeStore(beat(0, "expired"));
    await show(store);
    expect(screen.getByRole("alert")).toBeTruthy();
    store.load.mockResolvedValue(beat(0, "ok"));
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(store.load).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("FR-AGT-2 dialog opens once per page load, not on every poll", async () => {
    const store = fakeStore(beat(0, "expired"));
    await show(store);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await flush();
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(store.load).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("alert")).toBeTruthy();

    // ok, then expired again: still no second dialog.
    store.load.mockResolvedValueOnce(beat(0, "ok"));
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    store.load.mockResolvedValue(beat(0, "expired"));
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("FR-AGT-2 a failed poll keeps an already visible banner", async () => {
    const store = fakeStore(beat(0, "expired"));
    await show(store);
    store.load.mockResolvedValue({ kind: "error", latest: null });
    await act(async () => {
      vi.advanceTimersByTime(30_000);
    });
    expect(store.load).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});
