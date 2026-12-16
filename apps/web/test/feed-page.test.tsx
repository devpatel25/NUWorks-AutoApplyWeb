// @vitest-environment jsdom
// FR-AGT-6 the feed page shows the laptop banner above the postings.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { LaptopStore } from "../src/lib/laptop-store";

const laptop: LaptopStore = {
  load: async () => ({
    kind: "ok",
    devices: [],
    heartbeat: null,
    checkIntervalMin: 30,
  }),
};

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}));
vi.mock("@/lib/supabase/laptop-store", () => ({
  browserLaptopStore: () => laptop,
}));
vi.mock("@/lib/supabase/feed-store", () => ({ browserFeedStore: () => null }));
vi.mock("@/lib/supabase/setup-progress", () => ({
  browserProgressStore: () => null,
}));

const { default: FeedPage } = await import("../src/app/feed/page");

afterEach(cleanup);

describe("FR-AGT-6 feed page", () => {
  test("FR-AGT-6 the feed page has the 'Your laptop' banner", async () => {
    render(<FeedPage />);
    const banner = await screen.findByRole("region", { name: "Your laptop" });
    expect(banner.textContent).toContain("No laptop is paired yet");
  });
});
