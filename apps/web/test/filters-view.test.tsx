// @vitest-environment jsdom
// FR-ONB-4 the filters page in a simulated browser: saved values in the form,
// Save, field errors, and the signed-out and error paths. Fake store.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { FiltersView } from "../src/components/filters-view";
import { FILTERS_MESSAGES, type FiltersRow } from "../src/lib/filters";
import type {
  FiltersLoaded,
  FiltersSaved,
  FiltersStore,
} from "../src/lib/filters-store";

const SAVED = {
  posted_within_days: 14,
  exclude_keywords: ["senior", "phd"],
  exclude_companies: ["Fictional Corp"],
  check_interval_min: 60,
  quiet_hours: { start: "22:00", end: "07:00" },
  coop_cycle: "Spring 2027",
};

function fakeStore(
  loaded: FiltersLoaded = { kind: "ok", row: SAVED },
  saved: () => Promise<FiltersSaved> = async () => "ok",
) {
  return {
    load: vi.fn(async () => loaded),
    save: vi.fn(async (row: FiltersRow) => (void row, saved())),
  } satisfies FiltersStore;
}
const field = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;
const save = () =>
  fireEvent.click(screen.getByRole("button", { name: "Save filters" }));

afterEach(cleanup);

describe("FR-ONB-4 filters page", () => {
  test("FR-ONB-4 the form shows the saved filters", async () => {
    render(<FiltersView store={fakeStore()} navigate={vi.fn()} />);
    await screen.findByRole("button", { name: "Save filters" });
    expect(field("Posted within").value).toBe("14");
    expect(field("Keywords to skip").value).toBe("senior\nphd");
    expect(field("Companies to skip").value).toBe("Fictional Corp");
    expect(field("Check for new postings every").value).toBe("60");
    expect(field("Quiet hours start").value).toBe("22:00");
    expect(field("Quiet hours end").value).toBe("07:00");
  });

  test("FR-ONB-4 Save writes the checked row and says it's saved", async () => {
    const store = fakeStore();
    render(<FiltersView store={store} navigate={vi.fn()} />);
    await screen.findByRole("button", { name: "Save filters" });
    fireEvent.change(field("Posted within"), { target: { value: "7" } });
    fireEvent.change(field("Keywords to skip"), {
      target: { value: "senior, phd, manager" },
    });
    save();
    expect((await screen.findByRole("status")).textContent).toBe(
      FILTERS_MESSAGES.saved,
    );
    expect(store.save).toHaveBeenCalledWith({
      posted_within_days: 7,
      exclude_keywords: ["senior", "phd", "manager"],
      exclude_companies: ["Fictional Corp"],
      check_interval_min: 60,
      quiet_hours: { start: "22:00", end: "07:00" },
      coop_cycle: "Spring 2027",
    });
  });

  test("FR-ONB-4 a bad field is marked and nothing is saved", async () => {
    const store = fakeStore();
    render(<FiltersView store={store} navigate={vi.fn()} />);
    await screen.findByRole("button", { name: "Save filters" });
    fireEvent.change(field("Quiet hours end"), { target: { value: "" } });
    save();
    expect((await screen.findByRole("alert")).textContent).toBe(
      FILTERS_MESSAGES.fixErrors,
    );
    expect(screen.getByText(FILTERS_MESSAGES.quietBoth)).toBeTruthy();
    expect(field("Quiet hours start").getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(store.save).not.toHaveBeenCalled();
  });

  test("FR-ONB-4 Save is disabled while saving", async () => {
    let finish: (r: FiltersSaved) => void = () => {};
    const store = fakeStore(
      { kind: "ok", row: SAVED },
      () => new Promise<FiltersSaved>((r) => (finish = r)),
    );
    render(<FiltersView store={store} navigate={vi.fn()} />);
    const button = await screen.findByRole("button", { name: "Save filters" });
    save();
    await waitFor(() =>
      expect((button as HTMLButtonElement).disabled).toBe(true),
    );
    finish("ok");
    await waitFor(() =>
      expect((button as HTMLButtonElement).disabled).toBe(false),
    );
  });

  test("FR-ONB-4 a failed save says so", async () => {
    render(
      <FiltersView
        store={fakeStore({ kind: "ok", row: SAVED }, async () => "error")}
        navigate={vi.fn()}
      />,
    );
    await screen.findByRole("button", { name: "Save filters" });
    save();
    expect((await screen.findByRole("alert")).textContent).toBe(
      FILTERS_MESSAGES.saveFailed,
    );
  });

  test("FR-ONB-4 a save that throws is a failed save", async () => {
    render(
      <FiltersView
        store={fakeStore({ kind: "ok", row: SAVED }, async () => {
          throw new Error("network");
        })}
        navigate={vi.fn()}
      />,
    );
    await screen.findByRole("button", { name: "Save filters" });
    save();
    expect((await screen.findByRole("alert")).textContent).toBe(
      FILTERS_MESSAGES.saveFailed,
    );
  });

  test("FR-ONB-4 a signed-out save goes to sign in", async () => {
    const navigate = vi.fn();
    render(
      <FiltersView
        store={fakeStore({ kind: "ok", row: SAVED }, async () => "signed-out")}
        navigate={navigate}
      />,
    );
    await screen.findByRole("button", { name: "Save filters" });
    save();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });

  test("FR-ONB-4 signed-out students are sent to sign in", async () => {
    const navigate = vi.fn();
    render(
      <FiltersView
        store={fakeStore({ kind: "signed-out" })}
        navigate={navigate}
      />,
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });

  test("FR-ONB-4 a failed load says so, and Try again reloads", async () => {
    const store = fakeStore({ kind: "error" });
    render(<FiltersView store={store} navigate={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toBe(
      FILTERS_MESSAGES.loadFailed,
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(store.load).toHaveBeenCalledTimes(2));
  });

  test("FR-ONB-4 no Supabase settings shows a plain message", () => {
    render(<FiltersView store={null} navigate={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toBe(
      FILTERS_MESSAGES.notSetUp,
    );
  });
});

describe("FR-ONB-6 the co-op cycle on the filters page", () => {
  const NOW = new Date("2026-12-15T22:00:00Z");

  test("FR-ONB-6 offers the coming cycles and saves the one picked", async () => {
    const store = fakeStore();
    render(<FiltersView store={store} navigate={vi.fn()} now={() => NOW} />);
    await screen.findByRole("button", { name: "Save filters" });
    const select = field("Co-op cycle") as unknown as HTMLSelectElement;
    expect(select.value).toBe("Spring 2027");
    expect([...select.options].map((o) => o.textContent)).toEqual([
      "Any cycle",
      "Spring 2027",
      "Fall 2027",
      "Spring 2028",
      "Fall 2028",
    ]);
    fireEvent.change(select, { target: { value: "Fall 2027" } });
    save();
    await screen.findByRole("status");
    expect(store.save.mock.calls[0]?.[0].coop_cycle).toBe("Fall 2027");
  });

  test("FR-ONB-6 a cycle that has started is marked next to the field", async () => {
    render(
      <FiltersView
        store={fakeStore({
          kind: "ok",
          row: { ...SAVED, coop_cycle: "Fall 2026" },
        })}
        navigate={vi.fn()}
        now={() => NOW}
      />,
    );
    await screen.findByRole("button", { name: "Save filters" });
    expect(screen.getByText(FILTERS_MESSAGES.cycleStarted)).toBeTruthy();
  });
});
