// @vitest-environment jsdom
// FR-ANL-4 the analytics page in a simulated browser: four metric tiles, the
// minutes estimate, and the usual signed-out, setup and error paths. Fake
// stores, fictional data.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { AnalyticsView } from "../src/components/analytics-view";
import { ANALYTICS_MESSAGES } from "../src/lib/analytics";
import type {
  AnalyticsLoaded,
  AnalyticsStore,
  MinutesStore,
} from "../src/lib/analytics-store";
import type { Progress } from "../src/lib/setup";
import type { Loaded, ProgressStore } from "../src/lib/setup-store";

const SEEN = "2026-12-01T00:00:00Z";
const NOW = new Date("2026-12-15T00:00:00Z"); // two weeks after SEEN
const sub = (hours: number, outcome: string | null) => ({
  status: "submitted",
  submitted_at: new Date(Date.parse(SEEN) + hours * 3_600_000).toISOString(),
  outcome,
  jobs: { first_seen_at: SEEN },
});
// 4 submitted: median 3 h, 1 interview, 2 with an outcome. 4 x 30 min = 2 h
// over 2 weeks = 1.0 h a week.
const DATA: AnalyticsLoaded = {
  kind: "ok",
  rows: [sub(0, "interview"), sub(2, "reject"), sub(4, null), sub(6, null)],
};

function fakeStore(loaded: AnalyticsLoaded = DATA) {
  return { load: vi.fn(async () => loaded) } satisfies AnalyticsStore;
}
function fakeProgress(loaded: Loaded = { kind: "ok", progress: "feed" }) {
  return {
    load: vi.fn(async () => loaded),
    save: vi.fn(async (p: Progress) => (void p, true)),
  } satisfies ProgressStore;
}
function fakeMinutes(saved: number | null = null) {
  return {
    load: vi.fn(() => saved),
    save: vi.fn((m: number) => void m),
  } satisfies MinutesStore;
}
function show(over: Partial<Parameters<typeof AnalyticsView>[0]> = {}) {
  const props = {
    store: fakeStore(),
    progress: fakeProgress(),
    minutes: fakeMinutes(),
    navigate: vi.fn(),
    now: () => NOW,
    ...over,
  };
  render(<AnalyticsView {...props} />);
  return props;
}
const tile = (label: string) =>
  within(screen.getByRole("region", { name: label }));
const minutesInput = () =>
  screen.getByLabelText("Minutes one manual application takes");

afterEach(cleanup);

describe("FR-ANL-4 analytics page", () => {
  test("FR-ANL-4 shows the four metrics with what they're based on", async () => {
    show();
    await screen.findByRole("region", { name: "Posting to submitted" });
    expect(tile("Posting to submitted").getByText("3.0 h")).toBeTruthy();
    expect(
      tile("Posting to submitted").getByText("Median over 4 submitted"),
    ).toBeTruthy();
    expect(tile("Interview rate").getByText("25%")).toBeTruthy();
    expect(tile("Interview rate").getByText("1 of 4 submitted")).toBeTruthy();
    expect(tile("Hours saved per week").getByText("1.0 h")).toBeTruthy();
    expect(tile("Outcome marked").getByText("50%")).toBeTruthy();
    expect(tile("Outcome marked").getByText("2 of 4 submitted")).toBeTruthy();
  });

  test("FR-ANL-4 the minutes estimate starts at 30, or the saved value", async () => {
    show();
    await screen.findByRole("region", { name: "Hours saved per week" });
    expect((minutesInput() as HTMLInputElement).value).toBe("30");
    cleanup();
    show({ minutes: fakeMinutes(60) });
    await screen.findByRole("region", { name: "Hours saved per week" });
    expect((minutesInput() as HTMLInputElement).value).toBe("60");
    expect(tile("Hours saved per week").getByText("2.0 h")).toBeTruthy();
  });

  test("FR-ANL-4 changing the estimate updates hours saved and remembers it", async () => {
    const { minutes } = show();
    await screen.findByRole("region", { name: "Hours saved per week" });
    fireEvent.change(minutesInput(), { target: { value: "90" } });
    expect(tile("Hours saved per week").getByText("3.0 h")).toBeTruthy();
    expect(
      tile("Hours saved per week").getByText(
        "At 90 min per manual application",
      ),
    ).toBeTruthy();
    expect(minutes.save).toHaveBeenCalledWith(90);
  });

  test("FR-ANL-4 a bad estimate is explained, not saved, and the last good one stays", async () => {
    const { minutes } = show();
    await screen.findByRole("region", { name: "Hours saved per week" });
    fireEvent.change(minutesInput(), { target: { value: "0" } });
    expect(screen.getByRole("alert").textContent).toBe(
      ANALYTICS_MESSAGES.badMinutes,
    );
    expect(tile("Hours saved per week").getByText("1.0 h")).toBeTruthy();
    expect(minutes.save).not.toHaveBeenCalled();
  });

  test("FR-ANL-4 with nothing submitted every tile says so", async () => {
    show({ store: fakeStore({ kind: "ok", rows: [] }) });
    await screen.findByRole("region", { name: "Interview rate" });
    expect(screen.getAllByText(ANALYTICS_MESSAGES.none)).toHaveLength(4);
  });

  test("FR-ANL-4 signed-out students are sent to sign in", async () => {
    const { navigate } = show({
      progress: fakeProgress({ kind: "signed-out" }),
    });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });

  test("FR-ANL-4 students with unfinished setup are sent back to it", async () => {
    const { navigate } = show({
      progress: fakeProgress({ kind: "ok", progress: "profile" }),
    });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/setup"));
  });

  test("FR-ANL-4 a signed-out read also goes to sign in", async () => {
    const { navigate } = show({ store: fakeStore({ kind: "signed-out" }) });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });

  test("FR-ANL-4 a failed load says so, and Try again reloads", async () => {
    const store = fakeStore({ kind: "error" });
    show({ store });
    expect((await screen.findByRole("alert")).textContent).toBe(
      ANALYTICS_MESSAGES.loadFailed,
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(store.load).toHaveBeenCalledTimes(2));
  });

  test("FR-ANL-4 a load that throws is shown as a failed load", async () => {
    const store = {
      load: vi.fn(async (): Promise<AnalyticsLoaded> => {
        throw new Error("blocked");
      }),
    };
    show({ store });
    expect((await screen.findByRole("alert")).textContent).toBe(
      ANALYTICS_MESSAGES.loadFailed,
    );
  });

  test("FR-ANL-4 no Supabase settings shows a plain message", () => {
    show({ store: null });
    expect(screen.getByRole("alert").textContent).toBe(
      ANALYTICS_MESSAGES.notSetUp,
    );
  });
});
