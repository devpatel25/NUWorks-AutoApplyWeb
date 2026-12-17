// @vitest-environment jsdom
// Links between the main screens (the feed had none, so the demo had to type
// addresses).
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test } from "vitest";
import { AppNav } from "../src/components/app-nav";

afterEach(cleanup);

describe("FR-APR-2 main navigation", () => {
  test("FR-APR-2 links every main screen, analytics, projects and filters included", () => {
    render(<AppNav current="/feed" />);
    const nav = within(screen.getByRole("navigation", { name: "Main" }));
    expect(
      nav
        .getAllByRole("link")
        .map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["Feed", "/feed"],
      ["Applications", "/applications"],
      ["Analytics", "/analytics"],
      ["Profile", "/profile"],
      ["Projects", "/projects"],
      ["Filters", "/filters"],
      ["Laptop", "/pair"],
    ]);
  });

  test("FR-APR-2 marks the current screen", () => {
    render(<AppNav current="/applications" />);
    const nav = within(screen.getByRole("navigation", { name: "Main" }));
    expect(
      nav
        .getAllByRole("link")
        .filter((a) => a.getAttribute("aria-current") === "page")
        .map((a) => a.textContent),
    ).toEqual(["Applications"]);
  });
});
