// @vitest-environment jsdom
// FR-ONB-3 the pairing screen in a simulated browser: a one-time code with a
// countdown, the laptop command, and the device list with Revoke. Fake store.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { PairingView } from "../src/components/pairing-view";
import { PAIR_EXPLAINER, pairInstallSteps } from "../src/lib/agent-session";
import { PAIRING_MESSAGES } from "../src/lib/pairing";
import type {
  DevicesLoaded,
  NewCode,
  PairingScreenStore,
} from "../src/lib/pairing-screen-store";

const NOW = Date.parse("2026-12-13T15:00:00.000Z");
const ORIGIN = "https://nuworks.example.app";
const COMMAND = `uv run agent pair --api-url ${ORIGIN} ABCD2345`;
const CODE: NewCode = {
  kind: "ok",
  code: "ABCD2345",
  expiresAt: "2026-12-13T15:10:00.000Z",
};
const DEVICES: DevicesLoaded = {
  kind: "ok",
  devices: [
    {
      id: "d1",
      name: "Work laptop",
      created_at: "2026-12-04T15:00:00Z",
      last_seen_at: "2026-12-04T03:00:00Z",
      revoked_at: null,
    },
    {
      id: "d2",
      name: "Old laptop",
      created_at: "2026-11-01T15:00:00Z",
      last_seen_at: null,
      revoked_at: "2026-12-06T15:00:00Z",
    },
  ],
};

function fakeStore(
  opts: {
    devices?: DevicesLoaded;
    code?: NewCode;
    revoke?: "ok" | "error";
  } = {},
) {
  return {
    devices: vi.fn(async () => opts.devices ?? DEVICES),
    newCode: vi.fn(async () => opts.code ?? CODE),
    revoke: vi.fn(async (id: string) => (void id, opts.revoke ?? "ok")),
  } satisfies PairingScreenStore;
}
function show(store: PairingScreenStore | null, navigate = vi.fn()) {
  render(<PairingView store={store} origin={ORIGIN} navigate={navigate} />);
  return navigate;
}
const deviceRow = (name: string) =>
  screen.getByText(name).closest("li") as HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("FR-ONB-3 pairing code", () => {
  test("FR-ONB-3 Get a code shows it, the laptop command and a countdown", async () => {
    const store = fakeStore();
    show(store);
    fireEvent.click(
      await screen.findByRole("button", { name: "Get a pairing code" }),
    );
    expect(await screen.findByText("ABCD2345")).toBeTruthy();
    expect(screen.getByText(COMMAND)).toBeTruthy();
    expect(screen.getByText("Expires in 10:00")).toBeTruthy();

    // Flush the pending passive effect so the 1s interval exists before time
    // moves; otherwise a slow run advances the clock with no interval yet.
    await act(async () => {});
    await act(async () => {
      vi.advanceTimersByTime(61_000);
    });
    expect(screen.getByText("Expires in 8:59")).toBeTruthy();
  });

  test("FR-ONB-3 an expired code is hidden and a new one can be made", async () => {
    const store = fakeStore();
    show(store);
    fireEvent.click(
      await screen.findByRole("button", { name: "Get a pairing code" }),
    );
    await screen.findByText("ABCD2345");
    await act(async () => {});
    await act(async () => {
      vi.advanceTimersByTime(10 * 60_000);
    });
    expect(screen.queryByText("ABCD2345")).toBeNull();
    expect(screen.getByText(PAIRING_MESSAGES.expired)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Get a new code" }));
    await waitFor(() => expect(store.newCode).toHaveBeenCalledTimes(2));
  });

  test("FR-ONB-3 too many codes says to wait", async () => {
    show(fakeStore({ code: { kind: "rate-limited" } }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Get a pairing code" }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      PAIRING_MESSAGES.rateLimited,
    );
  });

  test("FR-ONB-3 a failed code request says so", async () => {
    show(fakeStore({ code: { kind: "error" } }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Get a pairing code" }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      PAIRING_MESSAGES.codeFailed,
    );
  });

  test("FR-ONB-3 signed out while asking for a code goes to sign in", async () => {
    const navigate = show(fakeStore({ code: { kind: "signed-out" } }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Get a pairing code" }),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });
});

describe("FR-AGT-2 FR-ONB-3 copy-paste command", () => {
  async function withCode() {
    show(fakeStore());
    fireEvent.click(
      await screen.findByRole("button", { name: "Get a pairing code" }),
    );
    await screen.findByText("ABCD2345");
  }
  const clipboard = (writeText: () => Promise<void>) =>
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

  test("FR-ONB-3 live code shows the 3 install steps and the explainer", async () => {
    await withCode();
    for (const step of pairInstallSteps)
      expect(screen.getByText(step)).toBeTruthy();
    expect(screen.getByText(PAIR_EXPLAINER)).toBeTruthy();
  });

  test("FR-ONB-3 Copy writes the exact command and says Copied", async () => {
    const writeText = vi.fn(async () => {});
    clipboard(writeText);
    await withCode();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await act(async () => {});
    expect(writeText).toHaveBeenCalledExactlyOnceWith(COMMAND);
    expect(screen.getByText("Copied")).toBeTruthy();
  });

  test("FR-ONB-3 a failed copy says to select the command by hand", async () => {
    clipboard(vi.fn(async () => Promise.reject(new Error("denied"))));
    await withCode();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await act(async () => {});
    expect(screen.queryByText("Copied")).toBeNull();
    expect(screen.getByText(/copy it by hand|select/i)).toBeTruthy();
  });
});

describe("FR-ONB-3 paired laptops", () => {
  test("FR-ONB-3 lists laptops with their state; only active ones can be revoked", async () => {
    show(fakeStore());
    await screen.findByText("Work laptop");
    const work = within(deviceRow("Work laptop"));
    expect(work.getByText("Last seen Dec 3")).toBeTruthy();
    expect(work.getByRole("button", { name: "Revoke" })).toBeTruthy();
    const old = within(deviceRow("Old laptop"));
    expect(old.getByText("Revoked Dec 6")).toBeTruthy();
    expect(old.queryByRole("button", { name: "Revoke" })).toBeNull();
  });

  test("FR-ONB-3 Revoke asks first, then revokes and reloads", async () => {
    const store = fakeStore();
    show(store);
    await screen.findByText("Work laptop");
    fireEvent.click(
      within(deviceRow("Work laptop")).getByRole("button", { name: "Revoke" }),
    );
    expect(screen.getByText(PAIRING_MESSAGES.revokeWarning)).toBeTruthy();
    expect(store.revoke).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(PAIRING_MESSAGES.revokeWarning)).toBeNull();

    fireEvent.click(
      within(deviceRow("Work laptop")).getByRole("button", { name: "Revoke" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Yes, revoke" }));
    await waitFor(() => expect(store.devices).toHaveBeenCalledTimes(2));
    expect(store.revoke).toHaveBeenCalledExactlyOnceWith("d1");
  });

  test("FR-ONB-3 a failed revoke says so", async () => {
    show(fakeStore({ revoke: "error" }));
    await screen.findByText("Work laptop");
    fireEvent.click(
      within(deviceRow("Work laptop")).getByRole("button", { name: "Revoke" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Yes, revoke" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      PAIRING_MESSAGES.revokeFailed,
    );
  });

  test("FR-ONB-3 Refresh reloads the list (after pairing on the laptop)", async () => {
    const store = fakeStore();
    show(store);
    await screen.findByText("Work laptop");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(store.devices).toHaveBeenCalledTimes(2));
  });

  test("FR-ONB-3 no laptops yet says so", async () => {
    show(fakeStore({ devices: { kind: "ok", devices: [] } }));
    expect(await screen.findByText(PAIRING_MESSAGES.noDevices)).toBeTruthy();
  });

  test("FR-ONB-3 signed-out students are sent to sign in", async () => {
    const navigate = show(fakeStore({ devices: { kind: "signed-out" } }));
    // Nothing on the page changes, so use vi.waitFor (it ticks fake timers).
    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });

  test("FR-ONB-3 a failed load says so, and Try again reloads", async () => {
    const store = fakeStore({ devices: { kind: "error" } });
    show(store);
    expect((await screen.findByRole("alert")).textContent).toBe(
      PAIRING_MESSAGES.loadFailed,
    );
    store.devices.mockResolvedValueOnce(DEVICES);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Work laptop");
  });

  test("FR-ONB-3 no Supabase settings shows a plain message", () => {
    show(null);
    expect(screen.getByRole("alert").textContent).toBe(
      PAIRING_MESSAGES.notSetUp,
    );
  });
});
