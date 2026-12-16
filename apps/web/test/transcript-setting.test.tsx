// @vitest-environment jsdom
// FR-TLR-9 the transcript switch on the profile page: the app stores only
// whether the transcript is ready, never the file. Fake store.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { TranscriptSetting } from "../src/components/transcript-setting";
import { TRANSCRIPT_MESSAGES } from "../src/lib/transcript";
import type {
  TranscriptLoaded,
  TranscriptSaved,
  TranscriptStore,
} from "../src/lib/transcript-store";

function fakeStore(
  loaded: TranscriptLoaded = { kind: "ok", added: false },
  saved: TranscriptSaved = "ok",
) {
  return {
    load: vi.fn(async () => loaded),
    save: vi.fn(async (added: boolean) => (void added, saved)),
  } satisfies TranscriptStore;
}
const LABEL = "My transcript is ready on my laptop";
const box = async () =>
  (await screen.findByRole("checkbox", { name: LABEL })) as HTMLInputElement;

afterEach(cleanup);

describe("FR-TLR-9 transcript setting", () => {
  test("FR-TLR-9 shows the saved flag", async () => {
    render(
      <TranscriptSetting store={fakeStore({ kind: "ok", added: true })} />,
    );
    expect((await box()).checked).toBe(true);
  });

  test("FR-TLR-9 turning it on saves it and says so", async () => {
    const store = fakeStore();
    render(<TranscriptSetting store={store} />);
    const b = await box();
    fireEvent.click(b);
    expect((await screen.findByRole("status")).textContent).toBe(
      TRANSCRIPT_MESSAGES.savedOn,
    );
    expect(store.save).toHaveBeenCalledWith(true);
    expect(b.checked).toBe(true);
  });

  test("FR-TLR-9 turning it off says postings that need it will wait", async () => {
    const store = fakeStore({ kind: "ok", added: true });
    render(<TranscriptSetting store={store} />);
    fireEvent.click(await box());
    expect((await screen.findByRole("status")).textContent).toBe(
      TRANSCRIPT_MESSAGES.savedOff,
    );
    expect(store.save).toHaveBeenCalledWith(false);
  });

  test("FR-TLR-9 a failed save keeps the old value and says so", async () => {
    render(<TranscriptSetting store={fakeStore(undefined, "error")} />);
    const b = await box();
    fireEvent.click(b);
    expect((await screen.findByRole("alert")).textContent).toBe(
      TRANSCRIPT_MESSAGES.saveFailed,
    );
    expect(b.checked).toBe(false);
  });

  test("FR-TLR-9 the app never asks for the file", async () => {
    render(<TranscriptSetting store={fakeStore()} />);
    await box();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.getByText(TRANSCRIPT_MESSAGES.explain)).toBeTruthy();
  });

  test("FR-TLR-9 signed out can't save it", async () => {
    render(<TranscriptSetting store={fakeStore({ kind: "signed-out" })} />);
    expect(await screen.findByText(TRANSCRIPT_MESSAGES.signedOut)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  test("FR-TLR-9 a failed load can be tried again", async () => {
    const store = fakeStore({ kind: "error" });
    render(<TranscriptSetting store={store} />);
    expect((await screen.findByRole("alert")).textContent).toBe(
      TRANSCRIPT_MESSAGES.loadFailed,
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(store.load).toHaveBeenCalledTimes(2));
  });

  test("FR-TLR-9 no Supabase says so", () => {
    render(<TranscriptSetting store={null} />);
    expect(screen.getByText(TRANSCRIPT_MESSAGES.notSetUp)).toBeTruthy();
  });

  test("FR-TLR-9 the text only promises what the app does: it keeps a switch, never the file", () => {
    expect(TRANSCRIPT_MESSAGES.savedOn).toBe(
      "Saved. Postings that ask for a transcript can now be approved.",
    );
    expect(TRANSCRIPT_MESSAGES.explain).toBe(
      "Tick this once your transcript is ready on your laptop and in your NUworks documents. The file never comes to this app; it only remembers this switch.",
    );
  });

  test("FR-TLR-9 with no profile yet it says to save the profile first", async () => {
    render(<TranscriptSetting store={fakeStore(undefined, "no-profile")} />);
    fireEvent.click(await box());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Save your profile above first, then turn this on.",
    );
  });
});
