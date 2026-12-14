// @vitest-environment jsdom
// FR-ONB-2 the setup wizard in a simulated browser: resumes at the saved step,
// saves on Continue, never skips ahead, and sends finished students to the feed.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ResumeRedirect } from "../src/components/resume-redirect";
import { SetupWizard } from "../src/components/setup-wizard";
import { type Progress, STEP_INFO } from "../src/lib/setup";
import type { Loaded, ProgressStore } from "../src/lib/setup-store";

function fakeStore(loaded: Loaded, saveOk = true) {
  return {
    load: vi.fn(async () => loaded),
    save: vi.fn(async (progress: Progress) => {
      void progress;
      return saveOk;
    }),
  } satisfies ProgressStore;
}
const at = (progress: Progress) => fakeStore({ kind: "ok", progress });
const click = (name: RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));
const heading = () => screen.findByRole("heading", { level: 2 });

afterEach(cleanup);

describe("FR-ONB-2 setup wizard", () => {
  test("FR-ONB-2 a new student starts at the profile step", async () => {
    render(<SetupWizard store={at("profile")} navigate={vi.fn()} />);
    expect((await heading()).textContent).toBe(STEP_INFO.profile.title);
    expect(screen.getByText("Step 1 of 6")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: STEP_INFO.profile.link?.label })
        .getAttribute("href"),
    ).toBe("/profile");
  });

  test("FR-ONB-2 reopening resumes at the saved step", async () => {
    render(<SetupWizard store={at("filters")} navigate={vi.fn()} />);
    expect((await heading()).textContent).toBe(STEP_INFO.filters.title);
    expect(screen.getByText("Step 5 of 6")).toBeTruthy();
  });

  test("FR-ONB-2 Continue saves the next step and shows it", async () => {
    const store = at("profile");
    render(<SetupWizard store={store} navigate={vi.fn()} />);
    await heading();
    click(/continue/i);
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
        STEP_INFO.install.title,
      ),
    );
    expect(store.save).toHaveBeenCalledExactlyOnceWith("install");
  });

  test("FR-ONB-2 finishing the last step saves done and opens the feed", async () => {
    const store = at("extras");
    const navigate = vi.fn();
    render(<SetupWizard store={store} navigate={navigate} />);
    await heading();
    click(/finish setup/i);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/feed"));
    expect(store.save).toHaveBeenCalledExactlyOnceWith("feed");
  });

  test("FR-ONB-2 going back and continuing never moves progress back", async () => {
    const store = at("pair");
    render(<SetupWizard store={store} navigate={vi.fn()} />);
    await heading();
    click(/back/i);
    expect((await heading()).textContent).toBe(STEP_INFO.install.title);
    click(/continue/i);
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
        STEP_INFO.pair.title,
      ),
    );
    expect(store.save).not.toHaveBeenCalled();
  });

  test("FR-ONB-2 later steps can't be opened yet", async () => {
    render(<SetupWizard store={at("pair")} navigate={vi.fn()} />);
    await heading();
    const button = (title: string) =>
      screen.getByRole("button", {
        name: new RegExp(title),
      }) as HTMLButtonElement;
    expect(button(STEP_INFO.profile.title).disabled).toBe(false);
    expect(button(STEP_INFO.github.title).disabled).toBe(true);
    fireEvent.click(button(STEP_INFO.profile.title));
    expect((await heading()).textContent).toBe(STEP_INFO.profile.title);
  });

  test("FR-ONB-2 a failed save stays on the step and says so", async () => {
    const store = fakeStore({ kind: "ok", progress: "profile" }, false);
    render(<SetupWizard store={store} navigate={vi.fn()} />);
    await heading();
    click(/continue/i);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      STEP_INFO.profile.title,
    );
  });

  test("FR-ONB-2 a signed-out student is sent to sign in", async () => {
    const navigate = vi.fn();
    render(
      <SetupWizard
        store={fakeStore({ kind: "signed-out" })}
        navigate={navigate}
      />,
    );
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/sign-in"));
  });

  test("FR-ONB-2 a finished student is sent to the feed", async () => {
    const navigate = vi.fn();
    render(<SetupWizard store={at("feed")} navigate={navigate} />);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/feed"));
  });

  test("FR-ONB-2 a load error offers to try again", async () => {
    const store = fakeStore({ kind: "error" });
    render(<SetupWizard store={store} navigate={vi.fn()} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    store.load.mockResolvedValueOnce({ kind: "ok", progress: "github" });
    click(/try again/i);
    expect((await heading()).textContent).toBe(STEP_INFO.github.title);
  });

  test("FR-ONB-2 a load that throws shows the error, not endless loading", async () => {
    const store = fakeStore({ kind: "ok", progress: "profile" });
    store.load.mockRejectedValueOnce(new Error("storage blocked"));
    render(<SetupWizard store={store} navigate={vi.fn()} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  test("FR-ONB-2 a save that throws stays on the step and says so", async () => {
    const store = at("profile");
    store.save.mockRejectedValueOnce(new Error("offline"));
    render(<SetupWizard store={store} navigate={vi.fn()} />);
    await heading();
    click(/continue/i);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
      STEP_INFO.profile.title,
    );
  });

  test("FR-ONB-2 without Supabase settings the wizard says so", async () => {
    render(<SetupWizard store={null} navigate={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /sign-in isn't set up/i,
    );
  });
});

describe("FR-ONB-2 landing page redirect", () => {
  test.each([
    ["pair", "/setup"],
    ["feed", "/feed"],
  ] as const)("FR-ONB-2 signed in at %s goes to %s", async (progress, path) => {
    const navigate = vi.fn();
    render(<ResumeRedirect store={at(progress)} navigate={navigate} />);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(path));
  });

  test("FR-ONB-2 a load that throws stays on the landing page", async () => {
    const store = fakeStore({ kind: "signed-out" });
    store.load.mockRejectedValueOnce(new Error("storage blocked"));
    const navigate = vi.fn();
    render(<ResumeRedirect store={store} navigate={navigate} />);
    await waitFor(() => expect(store.load).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(navigate).not.toHaveBeenCalled();
  });

  test("FR-ONB-2 signed out stays on the landing page", async () => {
    const store = fakeStore({ kind: "signed-out" });
    const navigate = vi.fn();
    render(<ResumeRedirect store={store} navigate={navigate} />);
    await waitFor(() => expect(store.load).toHaveBeenCalled());
    expect(navigate).not.toHaveBeenCalled();
  });
});
