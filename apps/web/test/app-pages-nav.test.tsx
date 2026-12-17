// @vitest-environment jsdom
// FR-APR-2 every main screen has the main menu, so no page is a dead end.
// The screens themselves are stubbed: this only checks the page layout.
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("@/components/applications-screen", () => ({
  ApplicationsScreen: () => null,
}));
vi.mock("@/components/analytics-screen", () => ({
  AnalyticsScreen: () => null,
}));
vi.mock("@/components/filters-screen", () => ({ FiltersScreen: () => null }));
vi.mock("@/components/projects-screen", () => ({ ProjectsScreen: () => null }));

const { default: ApplicationsPage } =
  await import("../src/app/applications/page");
const { default: AnalyticsPage } = await import("../src/app/analytics/page");
const { default: FiltersPage } = await import("../src/app/filters/page");
const { default: ProjectsPage } = await import("../src/app/projects/page");

afterEach(cleanup);

describe("FR-APR-2 main menu on every screen", () => {
  test.each([
    ["Applications", ApplicationsPage],
    ["Analytics", AnalyticsPage],
    ["Filters", FiltersPage],
    ["Projects", ProjectsPage],
  ])("FR-APR-2 the %s page shows the menu with itself marked", (name, Page) => {
    render(<Page />);
    const nav = within(screen.getByRole("navigation", { name: "Main" }));
    expect(
      nav
        .getAllByRole("link")
        .filter((a) => a.getAttribute("aria-current") === "page")
        .map((a) => a.textContent),
    ).toEqual([name]);
  });
});
