// @vitest-environment jsdom
// FR-APR-2 the feed in a simulated browser: cards in score order, Tailor, Skip,
// Restore, manual-only postings, and plain errors. Fake stores, fictional jobs.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { FeedView } from "../src/components/feed-view";
import { FEED_MESSAGES } from "../src/lib/feed";
import type { FeedLoaded, FeedStore, MoveResult } from "../src/lib/feed-store";
import type { Progress } from "../src/lib/setup";
import type { Loaded, ProgressStore } from "../src/lib/setup-store";
import { URL_A, app, job } from "./feed-fixtures";

const DATA: FeedLoaded = {
  kind: "ok",
  jobs: [
    job("j1", { title: "Data Analyst Co-op", score: 60 }),
    job("j2", {
      title: "Robotics Co-op",
      score: 90,
      matched_terms: ["C++", "ROS"],
    }),
    job("j3", { title: "Old Skipped Co-op", deadline: "2020-01-01T00:00:00Z" }),
    job("j4", {
      title: "Manual Co-op",
      score: 10,
      manual_reason: "Apply on NUworks: needs a portfolio",
    }),
  ],
  applications: [
    app("a1", "j1"),
    app("a2", "j2"),
    app("a3", "j3", "skipped"),
    app("a4", "j4"),
  ],
};

function fakeFeed(loaded: FeedLoaded = DATA, result: MoveResult = "ok") {
  return {
    load: vi.fn(async () => loaded),
    move: vi.fn(async (id: string, from: string, to: string) => {
      void id;
      void from;
      void to;
      return result;
    }),
  } satisfies FeedStore;
}
function fakeProgress(loaded: Loaded = { kind: "ok", progress: "feed" }) {
  return {
    load: vi.fn(async () => loaded),
    save: vi.fn(async (p: Progress) => (void p, true)),
  } satisfies ProgressStore;
}
const titles = () =>
  screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
const card = (title: string) =>
  screen
    .getByRole("heading", { level: 3, name: title })
    .closest("article") as HTMLElement;

afterEach(cleanup);

describe("FR-APR-2 feed", () => {
  test("FR-APR-2 new matches show highest score first, with their details", async () => {
    render(
      <FeedView
        store={fakeFeed()}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Robotics Co-op");
    expect(titles()).toEqual([
      "Robotics Co-op",
      "Data Analyst Co-op",
      "Manual Co-op",
    ]);
    const robotics = within(card("Robotics Co-op"));
    expect(
      robotics.getByText("Fictional Robotics Inc · Boston, MA"),
    ).toBeTruthy();
    expect(robotics.getByText("Score 90 · matches: C++, ROS")).toBeTruthy();
    expect(robotics.getByText("Deadline Dec 20")).toBeTruthy();
  });

  test("FR-APR-2 Tailor sends the job to the laptop and takes the card off the feed", async () => {
    const store = fakeFeed();
    render(
      <FeedView store={store} progress={fakeProgress()} navigate={vi.fn()} />,
    );
    await screen.findByText("Robotics Co-op");
    fireEvent.click(
      within(card("Robotics Co-op")).getByRole("button", { name: /tailor/i }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Robotics Co-op")).toBeNull(),
    );
    expect(store.move).toHaveBeenCalledExactlyOnceWith(
      "a2",
      "new_match",
      "tailoring",
    );
    expect(screen.getByText(FEED_MESSAGES.tailoring)).toBeTruthy();
  });

  test("FR-APR-2 Skip moves the card to the Skipped tab, where Restore brings it back", async () => {
    const store = fakeFeed();
    render(
      <FeedView store={store} progress={fakeProgress()} navigate={vi.fn()} />,
    );
    await screen.findByText("Data Analyst Co-op");
    fireEvent.click(
      within(card("Data Analyst Co-op")).getByRole("button", { name: /skip/i }),
    );
    await waitFor(() =>
      expect(screen.queryByText("Data Analyst Co-op")).toBeNull(),
    );
    expect(store.move).toHaveBeenCalledWith("a1", "new_match", "skipped");

    fireEvent.click(screen.getByRole("button", { name: /^skipped/i }));
    fireEvent.click(
      within(card("Data Analyst Co-op")).getByRole("button", {
        name: /restore/i,
      }),
    );
    await waitFor(() =>
      expect(store.move).toHaveBeenCalledWith("a1", "skipped", "new_match"),
    );
    fireEvent.click(screen.getByRole("button", { name: /^new/i }));
    expect(await screen.findByText("Data Analyst Co-op")).toBeTruthy();
  });

  test("FR-APR-2 a skipped job past its deadline can't be restored", async () => {
    render(
      <FeedView
        store={fakeFeed()}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Robotics Co-op");
    fireEvent.click(screen.getByRole("button", { name: /^skipped/i }));
    const old = within(card("Old Skipped Co-op"));
    expect(
      (old.getByRole("button", { name: /restore/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(old.getByText(/deadline passed/i)).toBeTruthy();
    expect(old.getByText(/can't be restored/i)).toBeTruthy();
  });

  test("FR-APR-2 a posting past its deadline offers neither Tailor nor Open on NUworks, and says why", async () => {
    const data: FeedLoaded = {
      kind: "ok",
      jobs: [
        job("j1", { title: "Closed Co-op", deadline: "2020-01-01T00:00:00Z" }),
      ],
      applications: [app("a1", "j1")],
    };
    render(
      <FeedView
        store={fakeFeed(data)}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Closed Co-op");
    const closed = within(card("Closed Co-op"));
    expect(closed.queryByRole("button", { name: /tailor/i })).toBeNull();
    expect(closed.queryByRole("link", { name: /open on nuworks/i })).toBeNull();
    expect(closed.getByText(/can't be applied to any more/i)).toBeTruthy();
    expect(
      (closed.getByRole("button", { name: /skip/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  test("FR-TLR-10 a manual posting with an unsafe link says it has no link", async () => {
    const data: FeedLoaded = {
      kind: "ok",
      jobs: [
        job("j1", {
          title: "Odd Link Co-op",
          manual_reason: "Apply on NUworks: needs a portfolio",
          url: "https://example.com/elsewhere",
        }),
      ],
      applications: [app("a1", "j1")],
    };
    render(
      <FeedView
        store={fakeFeed(data)}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Odd Link Co-op");
    const odd = within(card("Odd Link Co-op"));
    expect(odd.queryByRole("link")).toBeNull();
    expect(odd.getByText(/no valid link/i)).toBeTruthy();
  });

  test("FR-APR-2 the tabs are toggle buttons that say which one is showing", async () => {
    render(
      <FeedView
        store={fakeFeed()}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Robotics Co-op");
    expect(screen.queryByRole("tab")).toBeNull();
    const fresh = screen.getByRole("button", { name: /^new/i });
    const skipped = screen.getByRole("button", { name: /^skipped/i });
    expect(fresh.getAttribute("aria-pressed")).toBe("true");
    expect(skipped.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(skipped);
    expect(fresh.getAttribute("aria-pressed")).toBe("false");
    expect(skipped.getAttribute("aria-pressed")).toBe("true");
  });

  test("FR-TLR-10 a manual-only posting offers Open on NUworks instead of Tailor", async () => {
    render(
      <FeedView
        store={fakeFeed()}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Manual Co-op");
    const manual = within(card("Manual Co-op"));
    expect(manual.queryByRole("button", { name: /tailor/i })).toBeNull();
    const link = manual.getByRole("link", { name: /open on nuworks/i });
    expect(link.getAttribute("href")).toBe(URL_A);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(
      manual.getByText("Apply on NUworks: needs a portfolio"),
    ).toBeTruthy();
  });

  test("FR-APR-2 a refused move says so and reloads the feed", async () => {
    const store = fakeFeed(DATA, "refused");
    render(
      <FeedView store={store} progress={fakeProgress()} navigate={vi.fn()} />,
    );
    await screen.findByText("Robotics Co-op");
    fireEvent.click(
      within(card("Robotics Co-op")).getByRole("button", { name: /skip/i }),
    );
    expect(await screen.findByText(FEED_MESSAGES.refused)).toBeTruthy();
    await waitFor(() => expect(store.load).toHaveBeenCalledTimes(2));
  });

  test("FR-ONB-2 a refused move reloads the rows without re-checking setup", async () => {
    const store = fakeFeed(DATA, "refused");
    const progress = fakeProgress();
    render(<FeedView store={store} progress={progress} navigate={vi.fn()} />);
    await screen.findByText("Robotics Co-op");
    fireEvent.click(
      within(card("Robotics Co-op")).getByRole("button", { name: /skip/i }),
    );
    await waitFor(() => expect(store.load).toHaveBeenCalledTimes(2));
    expect(progress.load).toHaveBeenCalledTimes(1);
  });

  test("FR-APR-2 a failed move keeps the card and shows an error", async () => {
    render(
      <FeedView
        store={fakeFeed(DATA, "error")}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    await screen.findByText("Robotics Co-op");
    fireEvent.click(
      within(card("Robotics Co-op")).getByRole("button", { name: /skip/i }),
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      FEED_MESSAGES.moveFailed,
    );
    expect(screen.getByText("Robotics Co-op")).toBeTruthy();
  });

  test("FR-APR-2 a card's buttons lock while its move is saving", async () => {
    let finish: (r: MoveResult) => void = () => {};
    const store = fakeFeed();
    store.move.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    render(
      <FeedView store={store} progress={fakeProgress()} navigate={vi.fn()} />,
    );
    await screen.findByText("Robotics Co-op");
    const robotics = within(card("Robotics Co-op"));
    fireEvent.click(robotics.getByRole("button", { name: /tailor/i }));
    await waitFor(() =>
      expect(
        (robotics.getByRole("button", { name: /skip/i }) as HTMLButtonElement)
          .disabled,
      ).toBe(true),
    );
    finish("ok");
    await waitFor(() =>
      expect(screen.queryByText("Robotics Co-op")).toBeNull(),
    );
  });

  test("FR-APR-2 an empty feed explains where matches come from", async () => {
    render(
      <FeedView
        store={fakeFeed({ kind: "ok", jobs: [], applications: [] })}
        progress={fakeProgress()}
        navigate={vi.fn()}
      />,
    );
    expect(await screen.findByText(FEED_MESSAGES.emptyFresh)).toBeTruthy();
  });

  test("FR-APR-2 a load error offers to try again", async () => {
    const store = fakeFeed({ kind: "error" });
    render(
      <FeedView store={store} progress={fakeProgress()} navigate={vi.fn()} />,
    );
    expect((await screen.findByRole("alert")).textContent).toBe(
      FEED_MESSAGES.loadFailed,
    );
    store.load.mockResolvedValueOnce(DATA);
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("Robotics Co-op")).toBeTruthy();
  });

  test("FR-APR-2 signed-out students are sent to sign in", async () => {
    const navigate = vi.fn();
    render(
      <FeedView
        store={fakeFeed()}
        progress={fakeProgress({ kind: "signed-out" })}
        navigate={navigate}
      />,
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });

  test("FR-ONB-2 students with unfinished setup are sent back to it", async () => {
    const navigate = vi.fn();
    const store = fakeFeed();
    render(
      <FeedView
        store={store}
        progress={fakeProgress({ kind: "ok", progress: "pair" })}
        navigate={navigate}
      />,
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/setup"));
    expect(store.load).not.toHaveBeenCalled();
  });

  test("FR-APR-2 without Supabase settings the feed says so", async () => {
    render(<FeedView store={null} progress={null} navigate={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toBe(
      FEED_MESSAGES.notSetUp,
    );
  });
});
