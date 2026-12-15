// @vitest-environment jsdom
// FR-ANL-1 the applications list in a simulated browser: rows with status and
// dates, the status filter, empty states and plain errors. Fake stores,
// fictional jobs.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ApplicationsView } from "../src/components/applications-view";
import {
  APPLICATION_MESSAGES,
  OUTCOME_MESSAGES,
  type Outcome,
  RETRY_MESSAGES,
  type RetryTarget,
} from "../src/lib/applications";
import type {
  ApplicationsLoaded,
  ApplicationsStore,
  OutcomeResult,
} from "../src/lib/applications-store";
import type { Progress } from "../src/lib/setup";
import type { Loaded, ProgressStore } from "../src/lib/setup-store";
import { app, job } from "./applications-fixtures";

const DATA: ApplicationsLoaded = {
  kind: "ok",
  applications: [
    app("a1", job("j1", { title: "Robotics Co-op" }), "submitted", {
      approved_at: "2026-12-05T15:00:00Z",
      submitted_at: "2026-12-06T15:00:00Z",
      outcome: "interview",
    }),
    app(
      "a2",
      job("j2", { title: "Data Co-op", employer: "Fictional Data LLC" }),
      "failed",
      {
        failure_reason: "NUworks session expired",
        approved_at: "2026-12-07T15:00:00Z",
      },
    ),
  ],
};

function fakeStore(
  loaded: ApplicationsLoaded = DATA,
  saved: () => Promise<OutcomeResult> = async () => "ok",
  retried: () => Promise<OutcomeResult> = async () => "ok",
) {
  return {
    load: vi.fn(async () => loaded),
    setOutcome: vi.fn(async (id: string, outcome: Outcome) => {
      void id;
      void outcome;
      return saved();
    }),
    retry: vi.fn(async (id: string, to: RetryTarget) => {
      void id;
      void to;
      return retried();
    }),
  } satisfies ApplicationsStore;
}
function fakeProgress(loaded: Loaded = { kind: "ok", progress: "feed" }) {
  return {
    load: vi.fn(async () => loaded),
    save: vi.fn(async (p: Progress) => (void p, true)),
  } satisfies ProgressStore;
}
const titles = () =>
  screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
const row = (title: string) =>
  screen
    .getByRole("heading", { level: 3, name: title })
    .closest("article") as HTMLElement;

afterEach(cleanup);

describe("FR-ANL-1 applications list", () => {
  test("FR-ANL-1 shows each application with its status and dates, newest first", async () => {
    render(
      <ApplicationsView
        store={fakeStore()}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Robotics Co-op");
    expect(titles()).toEqual(["Data Co-op", "Robotics Co-op"]);

    const robotics = within(row("Robotics Co-op"));
    expect(robotics.getByText("Fictional Robotics Inc")).toBeTruthy();
    expect(robotics.getByText("Submitted")).toBeTruthy();
    expect(
      robotics.getByText("Found Dec 3 · Approved Dec 5 · Submitted Dec 6"),
    ).toBeTruthy();
    expect(robotics.getByText("Outcome: Interview")).toBeTruthy();

    const data = within(row("Data Co-op"));
    expect(data.getByText("Failed")).toBeTruthy();
    expect(data.getByText("Reason: NUworks session expired")).toBeTruthy();
  });

  test("FR-ANL-1 the status filter shows only that status", async () => {
    render(
      <ApplicationsView
        store={fakeStore()}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Robotics Co-op");
    const filter = screen.getByRole("combobox", { name: /status/i });
    expect(
      within(filter).getByRole("option", { name: "Submitted (1)" }),
    ).toBeTruthy();

    fireEvent.change(filter, { target: { value: "submitted" } });
    expect(titles()).toEqual(["Robotics Co-op"]);

    fireEvent.change(filter, { target: { value: "expired" } });
    expect(screen.queryAllByRole("heading", { level: 3 })).toEqual([]);
    expect(screen.getByText(APPLICATION_MESSAGES.emptyFilter)).toBeTruthy();

    fireEvent.change(filter, { target: { value: "all" } });
    expect(titles()).toHaveLength(2);
  });

  test("FR-ANL-1 the outcome filter narrows the list, alongside status", async () => {
    render(
      <ApplicationsView
        store={fakeStore()}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Robotics Co-op");
    const outcome = screen.getByRole("combobox", { name: /outcome/i });
    expect(
      within(outcome).getByRole("option", { name: "Interview (1)" }),
    ).toBeTruthy();

    fireEvent.change(outcome, { target: { value: "interview" } });
    expect(titles()).toEqual(["Robotics Co-op"]);

    fireEvent.change(outcome, { target: { value: "reject" } });
    expect(screen.getByText(APPLICATION_MESSAGES.emptyFilter)).toBeTruthy();

    fireEvent.change(outcome, { target: { value: "all" } });
    fireEvent.change(screen.getByRole("combobox", { name: /status/i }), {
      target: { value: "failed" },
    });
    expect(titles()).toEqual(["Data Co-op"]);
  });

  test("FR-ANL-1 with no applications it points to the feed", async () => {
    render(
      <ApplicationsView
        store={fakeStore({ kind: "ok", applications: [] })}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText(APPLICATION_MESSAGES.empty);
    expect(
      screen.getByRole("link", { name: /feed/i }).getAttribute("href"),
    ).toBe("/feed");
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  test("FR-ANL-1 signed-out students are sent to sign in", async () => {
    const navigate = vi.fn();
    const store = fakeStore();
    render(
      <ApplicationsView
        store={store}
        progress={fakeProgress({ kind: "signed-out" })}
        navigate={navigate}
      />,
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
    expect(store.load).not.toHaveBeenCalled();
  });

  test("FR-ANL-1 students with unfinished setup are sent back to it", async () => {
    const navigate = vi.fn();
    render(
      <ApplicationsView
        store={fakeStore()}
        progress={fakeProgress({ kind: "ok", progress: "pair" })}
        navigate={navigate}
      />,
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/setup"));
  });

  test("FR-ANL-1 a signed-out list read also goes to sign in", async () => {
    const navigate = vi.fn();
    render(
      <ApplicationsView
        store={fakeStore({ kind: "signed-out" })}
        progress={null}
        navigate={navigate}
      />,
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });

  test("FR-ANL-1 a failed load says so, and Try again reloads", async () => {
    const store = fakeStore({ kind: "error" });
    render(
      <ApplicationsView
        store={store}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      APPLICATION_MESSAGES.loadFailed,
    );
    store.load.mockResolvedValueOnce(DATA);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByText("Robotics Co-op");
    expect(store.load).toHaveBeenCalledTimes(2);
  });

  test("FR-ANL-1 a load that throws is shown as a failed load", async () => {
    const store = {
      load: vi.fn(async (): Promise<ApplicationsLoaded> => {
        throw new Error("storage blocked");
      }),
      setOutcome: vi.fn(async (): Promise<OutcomeResult> => "ok"),
      retry: vi.fn(async (): Promise<OutcomeResult> => "ok"),
    };
    render(
      <ApplicationsView
        store={store}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      APPLICATION_MESSAGES.loadFailed,
    );
  });

  test("FR-ANL-1 no Supabase settings shows a plain message", () => {
    render(
      <ApplicationsView store={null} progress={null} navigate={vi.fn()} />,
    );
    expect(screen.getByRole("alert").textContent).toBe(
      APPLICATION_MESSAGES.notSetUp,
    );
  });
});

describe("FR-APR-3 link to the review screen", () => {
  test("FR-APR-3 only applications waiting for approval link to their review", async () => {
    render(
      <ApplicationsView
        store={fakeStore({
          ...DATA,
          applications: [
            ...DATA.applications,
            app("a3", job("j3", { title: "Web Co-op" }), "pending_approval"),
          ],
        })}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Web Co-op");
    const link = within(row("Web Co-op")).getByRole("link", {
      name: "Review and approve",
    });
    expect(link.getAttribute("href")).toBe("/review/a3");
    expect(
      within(row("Robotics Co-op")).queryByRole("link", { name: /review/i }),
    ).toBeNull();
  });
});

describe("FR-ANL-2 outcome marking on the list", () => {
  const outcomeGroup = (title: string) =>
    within(row(title)).getByRole("group", { name: `Outcome for ${title}` });
  const pressed = (title: string) =>
    within(outcomeGroup(title))
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true")
      .map((b) => b.textContent);

  test("FR-ANL-2 submitted applications get the three outcome buttons; others don't", async () => {
    render(
      <ApplicationsView
        store={fakeStore()}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Robotics Co-op");
    const buttons = within(outcomeGroup("Robotics Co-op"))
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(buttons).toEqual(["Interview", "Rejected", "No reply"]);
    expect(pressed("Robotics Co-op")).toEqual(["Interview"]);
    expect(within(row("Data Co-op")).queryByRole("group")).toBeNull();
  });

  test("FR-ANL-2 one tap saves the outcome and the row shows it", async () => {
    const store = fakeStore();
    render(
      <ApplicationsView
        store={store}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Robotics Co-op");
    fireEvent.click(
      within(outcomeGroup("Robotics Co-op")).getByRole("button", {
        name: "No reply",
      }),
    );
    await waitFor(() =>
      expect(pressed("Robotics Co-op")).toEqual(["No reply"]),
    );
    expect(store.setOutcome).toHaveBeenCalledWith("a1", "ghosted");
    expect(
      within(row("Robotics Co-op")).getByText("Outcome: No reply"),
    ).toBeTruthy();
    expect(store.load).toHaveBeenCalledTimes(1);
  });

  test("FR-ANL-2 buttons are disabled while the save is in flight", async () => {
    let finish: (r: OutcomeResult) => void = () => {};
    const store = fakeStore(
      DATA,
      () => new Promise<OutcomeResult>((r) => (finish = r)),
    );
    render(
      <ApplicationsView
        store={store}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Robotics Co-op");
    fireEvent.click(
      within(outcomeGroup("Robotics Co-op")).getByRole("button", {
        name: "Rejected",
      }),
    );
    await waitFor(() =>
      expect(
        within(outcomeGroup("Robotics Co-op"))
          .getAllByRole("button")
          .every((b) => (b as HTMLButtonElement).disabled),
      ).toBe(true),
    );
    finish("ok");
    await waitFor(() =>
      expect(pressed("Robotics Co-op")).toEqual(["Rejected"]),
    );
    expect(
      within(outcomeGroup("Robotics Co-op"))
        .getAllByRole("button")
        .some((b) => (b as HTMLButtonElement).disabled),
    ).toBe(false);
  });

  const failures: [string, () => Promise<OutcomeResult>, string][] = [
    ["refused", async () => "refused", OUTCOME_MESSAGES.refused],
    ["error", async () => "error", OUTCOME_MESSAGES.saveFailed],
    [
      "a throw",
      async (): Promise<OutcomeResult> => {
        throw new Error("network");
      },
      OUTCOME_MESSAGES.saveFailed,
    ],
  ];
  test.each(failures)(
    "FR-ANL-2 a save that fails (%s) says so and keeps the old outcome",
    async (_name, saved, message) => {
      render(
        <ApplicationsView
          store={fakeStore(DATA, saved)}
          progress={fakeProgress()}
          navigate={vi.fn()}
        />,
      );
      await screen.findByText("Robotics Co-op");
      fireEvent.click(
        within(outcomeGroup("Robotics Co-op")).getByRole("button", {
          name: "Rejected",
        }),
      );
      expect(
        (await within(row("Robotics Co-op")).findByRole("alert")).textContent,
      ).toBe(message);
      expect(pressed("Robotics Co-op")).toEqual(["Interview"]);
    },
  );

  test("FR-ANL-2 a signed-out save goes to sign in", async () => {
    const navigate = vi.fn();
    render(
      <ApplicationsView
        store={fakeStore(DATA, async () => "signed-out")}
        progress={fakeProgress()}
        navigate={navigate}
      />,
    );
    await screen.findByText("Robotics Co-op");
    fireEvent.click(
      within(outcomeGroup("Robotics Co-op")).getByRole("button", {
        name: "Rejected",
      }),
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });
});

describe("FR-APR-8 Retry on the list", () => {
  const retryButton = (title: string) =>
    within(row(title)).queryByRole("button", { name: "Retry" });

  test("FR-APR-8 only failed applications show Retry", async () => {
    render(
      <ApplicationsView
        store={fakeStore()}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Data Co-op");
    expect(retryButton("Data Co-op")).not.toBeNull();
    expect(retryButton("Robotics Co-op")).toBeNull();
  });

  test("FR-APR-8 Retry on a failed submit sends it back to approved and says so", async () => {
    const store = fakeStore();
    render(
      <ApplicationsView
        store={store}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Data Co-op");
    fireEvent.click(retryButton("Data Co-op") as HTMLElement);
    expect(
      (await within(row("Data Co-op")).findByRole("status")).textContent,
    ).toBe(RETRY_MESSAGES.approved);
    expect(store.retry).toHaveBeenCalledWith("a2", "approved");
    const data = within(row("Data Co-op"));
    expect(data.getByText("Approved, waiting to submit")).toBeTruthy();
    expect(data.queryByText(/NUworks session expired/)).toBeNull();
    expect(retryButton("Data Co-op")).toBeNull();
  });

  const failures: [string, () => Promise<OutcomeResult>, string][] = [
    ["refused", async () => "refused", RETRY_MESSAGES.refused],
    ["error", async () => "error", RETRY_MESSAGES.failed],
    [
      "a throw",
      async (): Promise<OutcomeResult> => {
        throw new Error("network");
      },
      RETRY_MESSAGES.failed,
    ],
  ];
  test.each(failures)(
    "FR-APR-8 a Retry that fails (%s) says so and leaves the row failed",
    async (_name, retried, message) => {
      render(
        <ApplicationsView
          store={fakeStore(DATA, async () => "ok", retried)}
          progress={fakeProgress()}
          navigate={vi.fn()}
        />,
      );
      await screen.findByText("Data Co-op");
      fireEvent.click(retryButton("Data Co-op") as HTMLElement);
      expect(
        (await within(row("Data Co-op")).findByRole("alert")).textContent,
      ).toBe(message);
      expect(within(row("Data Co-op")).getByText("Failed")).toBeTruthy();
    },
  );

  test("FR-APR-8 a signed-out Retry goes to sign in", async () => {
    const navigate = vi.fn();
    render(
      <ApplicationsView
        store={fakeStore(
          DATA,
          async () => "ok",
          async () => "signed-out",
        )}
        progress={fakeProgress()}
        navigate={navigate}
      />,
    );
    await screen.findByText("Data Co-op");
    fireEvent.click(retryButton("Data Co-op") as HTMLElement);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });
});
