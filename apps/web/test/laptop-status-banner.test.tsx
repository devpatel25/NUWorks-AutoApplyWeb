// @vitest-environment jsdom
// FR-AGT-6 / FR-AGT-2 the laptop banner on the feed. Fake store and clock.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { LaptopStatusBanner } from "../src/components/laptop-status-banner";
import { LAPTOP_MESSAGES } from "../src/lib/laptop-status";
import type { LaptopLoaded, LaptopStore } from "../src/lib/laptop-store";

const NOW = new Date("2026-12-15T22:00:00Z");
const minutesAgo = (m: number) =>
  new Date(NOW.getTime() - m * 60_000).toISOString();
const loaded = (
  heartbeat: unknown,
  devices: unknown[] = [{ id: "dev1", revoked_at: null }],
): LaptopLoaded => ({ kind: "ok", devices, heartbeat, checkIntervalMin: 30 });
const beat = (m: number, nuworks_session = "ok") => ({
  device_id: "dev1",
  created_at: minutesAgo(m),
  detail: { last_scrape_at: minutesAgo(m), version: "0.1.0", nuworks_session },
});
function fakeStore(result: LaptopLoaded) {
  return { load: vi.fn(async () => result) } satisfies LaptopStore;
}
const show = (store: LaptopStore | null) =>
  render(<LaptopStatusBanner store={store} now={() => NOW} />);
const region = () => screen.findByRole("region", { name: "Your laptop" });

afterEach(cleanup);

describe("FR-AGT-6 laptop banner", () => {
  test("FR-AGT-6 online shows when it last checked NUworks", async () => {
    show(fakeStore(loaded(beat(5))));
    expect((await region()).textContent).toBe(
      "Laptop online. Last checked NUworks 5 min ago.",
    );
  });

  test("FR-AGT-6 offline shows the command to start it", async () => {
    show(fakeStore(loaded(beat(90))));
    const r = await region();
    expect(r.textContent).toContain("Laptop offline. Last seen 1 h ago.");
    expect(screen.getByText("agent run").tagName).toBe("CODE");
  });

  test("FR-AGT-2 an expired NUworks login shows the login command", async () => {
    show(fakeStore(loaded(beat(2, "expired"))));
    const r = await region();
    expect(r.textContent).toContain(LAPTOP_MESSAGES.login);
    expect(screen.getByText("agent login").tagName).toBe("CODE");
  });

  test("FR-AGT-6 no laptop links to pairing", async () => {
    show(fakeStore(loaded(null, [])));
    await region();
    expect(
      screen
        .getByRole("link", { name: "Pair your laptop" })
        .getAttribute("href"),
    ).toBe("/pair");
  });

  test("FR-AGT-6 a failed load can be tried again", async () => {
    const store = fakeStore({ kind: "error" });
    show(store);
    expect((await region()).textContent).toContain(LAPTOP_MESSAGES.loadFailed);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(store.load).toHaveBeenCalledTimes(2));
  });

  test("FR-AGT-6 signed out or no Supabase shows nothing", async () => {
    const store = fakeStore({ kind: "signed-out" });
    const { container } = show(store);
    await waitFor(() => expect(store.load).toHaveBeenCalled());
    expect(container.textContent).toBe("");
    cleanup();
    expect(show(null).container.textContent).toBe("");
  });
});
