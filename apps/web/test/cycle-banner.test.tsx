// @vitest-environment jsdom
// FR-ONB-6 the feed banner when the saved co-op cycle has started. Fake store
// and clock.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { CycleBanner } from "../src/components/cycle-banner";
import { CYCLE_MESSAGES } from "../src/lib/coop-cycle";
import type { CycleLoaded, CycleStore } from "../src/lib/cycle-store";

const NOW = new Date("2026-12-15T22:00:00Z");
function fakeStore(result: CycleLoaded) {
  return { load: vi.fn(async () => result) } satisfies CycleStore;
}
const show = (store: CycleStore | null) =>
  render(<CycleBanner store={store} now={() => NOW} />);

afterEach(cleanup);

describe("FR-ONB-6 co-op cycle banner", () => {
  test("FR-ONB-6 a started cycle asks the student to update the filter", async () => {
    show(fakeStore({ kind: "ok", coopCycle: "Fall 2026" }));
    const banner = await screen.findByRole("region", { name: "Co-op cycle" });
    expect(banner.textContent).toContain(CYCLE_MESSAGES.stale("Fall 2026"));
    expect(
      screen
        .getByRole("link", { name: "Update your filters" })
        .getAttribute("href"),
    ).toBe("/filters");
  });

  test.each([
    [{ kind: "ok", coopCycle: "Spring 2027" }],
    [{ kind: "ok", coopCycle: null }],
    [{ kind: "error" }],
    [{ kind: "signed-out" }],
  ] satisfies [CycleLoaded][])("FR-ONB-6 %j shows nothing", async (result) => {
    const store = fakeStore(result);
    const { container } = show(store);
    await waitFor(() => expect(store.load).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  test("FR-ONB-6 no Supabase shows nothing", () => {
    expect(show(null).container.textContent).toBe("");
  });
});
