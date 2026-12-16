// @vitest-environment jsdom
// FR-TLR-8 the projects page in a simulated browser: the GitHub username,
// ticking GitHub repos, and adding or editing your own projects. Fake store.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ProjectsView } from "../src/components/projects-view";
import { PROJECTS_MESSAGES } from "../src/lib/projects";
import type {
  ManualSummary,
  ProjectsLoaded,
  ProjectsSaved,
  ProjectsStore,
} from "../src/lib/projects-store";
import { SETUP_DONE, startPath } from "../src/lib/setup";

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const ROWS = [
  {
    id: ID(1),
    source: "github",
    repo_full_name: "octo/zeta-bot",
    title: "zeta-bot",
    summary: { description: "A robot that sorts mail." },
    ticked: true,
  },
  {
    id: ID(2),
    source: "manual",
    repo_full_name: null,
    title: "Study Group Scheduler",
    summary: {
      what_built: "Finds shared free time.",
      tech: ["TypeScript"],
      role: null,
      links: [],
    },
    ticked: true,
  },
];
const LOADED: ProjectsLoaded = { kind: "ok", username: "octo", rows: ROWS };

function fakeStore(
  loaded: ProjectsLoaded = LOADED,
  result: ProjectsSaved = "ok",
) {
  return {
    load: vi.fn(async () => loaded),
    saveUsername: vi.fn(async (u: string | null) => (void u, result)),
    setTicked: vi.fn(
      async (id: string, t: boolean) => (void id, void t, result),
    ),
    addManual: vi.fn(
      async (title: string, s: ManualSummary) => (void title, void s, result),
    ),
    updateManual: vi.fn(
      async (id: string, title: string, s: ManualSummary) => (
        void id,
        void title,
        void s,
        result
      ),
    ),
  } satisfies ProjectsStore;
}

const show = (store: ProjectsStore | null, navigate = vi.fn()) => {
  render(<ProjectsView store={store} navigate={navigate} />);
  return navigate;
};
const input = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

afterEach(cleanup);

describe("FR-TLR-8 projects page: GitHub username", () => {
  test("FR-TLR-8 shows the saved name and saves a new one", async () => {
    const store = fakeStore();
    show(store);
    expect(
      ((await screen.findByLabelText("GitHub username")) as HTMLInputElement)
        .value,
    ).toBe("octo");
    fireEvent.change(input("GitHub username"), {
      target: { value: " octo-cat " },
    });
    click("Save username");
    expect((await screen.findByRole("status")).textContent).toBe(
      PROJECTS_MESSAGES.usernameSaved,
    );
    expect(store.saveUsername).toHaveBeenCalledWith("octo-cat");
  });

  test("FR-TLR-8 a bad name is refused before saving", async () => {
    const store = fakeStore();
    show(store);
    await screen.findByLabelText("GitHub username");
    fireEvent.change(input("GitHub username"), {
      target: { value: "not a name" },
    });
    click("Save username");
    expect((await screen.findByRole("alert")).textContent).toBe(
      PROJECTS_MESSAGES.badUsername,
    );
    expect(store.saveUsername).not.toHaveBeenCalled();
  });
});

describe("FR-TLR-8 projects page: GitHub projects", () => {
  test("FR-TLR-8 a ticked repo can be unticked", async () => {
    const store = fakeStore();
    show(store);
    const box = (await screen.findByRole("checkbox", {
      name: "zeta-bot",
    })) as HTMLInputElement;
    expect(box.checked).toBe(true);
    expect(screen.getByText("A robot that sorts mail.")).toBeTruthy();
    fireEvent.click(box);
    await waitFor(() => expect(box.checked).toBe(false));
    expect(store.setTicked).toHaveBeenCalledWith(ID(1), false);
  });

  test("FR-TLR-8 a failed tick stays as it was and says so", async () => {
    const store = fakeStore(LOADED, "error");
    show(store);
    const box = (await screen.findByRole("checkbox", {
      name: "zeta-bot",
    })) as HTMLInputElement;
    fireEvent.click(box);
    expect((await screen.findByRole("alert")).textContent).toBe(
      PROJECTS_MESSAGES.saveFailed,
    );
    expect(box.checked).toBe(true);
  });

  test("FR-TLR-8 no repos yet says the laptop reads them", async () => {
    show(fakeStore({ kind: "ok", username: null, rows: [] }));
    expect(await screen.findByText(PROJECTS_MESSAGES.noRepos)).toBeTruthy();
  });
});

describe("FR-TLR-8 projects page: your own projects", () => {
  test("FR-TLR-8 Add a project saves a new entry and reloads", async () => {
    const store = fakeStore();
    show(store);
    await screen.findByLabelText("GitHub username");
    click("Add a project");
    fireEvent.change(input("Title"), { target: { value: "Robot arm" } });
    fireEvent.change(input("What you built"), {
      target: { value: "A 3-axis arm for a class." },
    });
    fireEvent.change(input("Tech"), { target: { value: "C++, ROS" } });
    click("Save project");
    expect((await screen.findByRole("status")).textContent).toBe(
      PROJECTS_MESSAGES.projectSaved,
    );
    expect(store.addManual).toHaveBeenCalledWith("Robot arm", {
      what_built: "A 3-axis arm for a class.",
      tech: ["C++", "ROS"],
      role: null,
      links: [],
    });
    expect(store.load).toHaveBeenCalledTimes(2);
    expect(screen.queryByLabelText("What you built")).toBeNull();
  });

  test("FR-TLR-8 Edit opens the entry and saves the change", async () => {
    const store = fakeStore();
    show(store);
    fireEvent.click(
      await screen.findByRole("button", { name: "Edit Study Group Scheduler" }),
    );
    expect(input("What you built").value).toBe("Finds shared free time.");
    fireEvent.change(input("Your role (optional)"), {
      target: { value: "Team lead" },
    });
    click("Save project");
    await screen.findByText(PROJECTS_MESSAGES.projectSaved);
    expect(store.updateManual).toHaveBeenCalledWith(
      ID(2),
      "Study Group Scheduler",
      {
        what_built: "Finds shared free time.",
        tech: ["TypeScript"],
        role: "Team lead",
        links: [],
      },
    );
  });

  test("FR-TLR-8 a bad entry is marked and nothing is saved", async () => {
    const store = fakeStore();
    show(store);
    await screen.findByLabelText("GitHub username");
    click("Add a project");
    fireEvent.change(input("Links (one per line)"), {
      target: { value: "http://example.com" },
    });
    click("Save project");
    const form = screen.getByRole("form", { name: "Project" });
    expect(await within(form).findAllByText("Required")).toHaveLength(2);
    expect(
      within(form).getByText("Must be an https:// web address"),
    ).toBeTruthy();
    expect(store.addManual).not.toHaveBeenCalled();
  });

  test("FR-TLR-8 a failed save keeps the form open", async () => {
    const store = fakeStore(LOADED, "error");
    show(store);
    await screen.findByLabelText("GitHub username");
    click("Add a project");
    fireEvent.change(input("Title"), { target: { value: "Robot arm" } });
    fireEvent.change(input("What you built"), {
      target: { value: "An arm." },
    });
    click("Save project");
    expect((await screen.findByRole("alert")).textContent).toBe(
      PROJECTS_MESSAGES.saveFailed,
    );
    expect(input("Title").value).toBe("Robot arm");
  });

  test("FR-TLR-8 your own projects can be unticked too", async () => {
    const store = fakeStore();
    show(store);
    fireEvent.click(
      await screen.findByRole("checkbox", { name: "Study Group Scheduler" }),
    );
    await waitFor(() =>
      expect(store.setTicked).toHaveBeenCalledWith(ID(2), false),
    );
  });
});

describe("FR-TLR-8 projects page: loading", () => {
  test("FR-TLR-8 signed out goes to sign-in", async () => {
    const navigate = show(fakeStore({ kind: "signed-out" }));
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(startPath(false, SETUP_DONE)),
    );
  });

  test("FR-TLR-8 a failed load can be tried again", async () => {
    const store = fakeStore({ kind: "error" });
    show(store);
    expect((await screen.findByRole("alert")).textContent).toBe(
      PROJECTS_MESSAGES.loadFailed,
    );
    click("Try again");
    await waitFor(() => expect(store.load).toHaveBeenCalledTimes(2));
  });

  test("FR-TLR-8 no Supabase says so", () => {
    show(null);
    expect(screen.getByRole("alert").textContent).toBe(
      PROJECTS_MESSAGES.notSetUp,
    );
  });
});
