// @vitest-environment jsdom
// FR-TLR-1 the /profile form in a simulated browser: errors per box, the
// route's 400, the draft kept on this device, and the form locked while saving.
// The server is a fake fetch; fictional data only.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Profile } from "@nuworks/contract";
import { ProfileForm } from "../src/components/profile-form";
import type {
  AccountProfile,
  ProfileAccount,
} from "../src/lib/profile-account";

const KEY = "nuworks.profile";
const saved = {
  contact: {
    full_name: "Jordan Demo",
    email: "jordan.demo@example.com",
    phone: null,
    location: null,
  },
  links: [],
  education: [],
  experience: [
    {
      company: "Fictional Robotics Inc",
      title: "Software Engineering Co-op",
      location: null,
      start_date: "2025-01",
      end_date: null,
      bullets: ["Built test tooling."],
    },
  ],
  skills: ["Python"],
};

const reply = (status: number, body: unknown) =>
  vi.fn(async () => Response.json(body, { status }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fillContact = () => {
  type("Full name", "Jordan Demo");
  type("Email", "jordan.demo@example.com");
};
const save = () =>
  fireEvent.click(screen.getByRole("button", { name: /save profile/i }));

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AC-2 errors show under each box", () => {
  test("FR-TLR-1 an empty form shows errors under name and email, without calling the server", async () => {
    const fetch = reply(200, { ok: true, persisted: false });
    vi.stubGlobal("fetch", fetch);
    render(<ProfileForm />);
    save();
    expect(await screen.findByText("Required")).toBeTruthy();
    expect(screen.getByText("Invalid email address")).toBeTruthy();
    expect(
      screen.getByLabelText("Full name").getAttribute("aria-invalid"),
    ).toBe("true");
    expect(fetch).not.toHaveBeenCalled();
  });

  test("FR-TLR-1 the server's 400 field errors show under the box", async () => {
    vi.stubGlobal(
      "fetch",
      reply(400, {
        error: "invalid_profile",
        field_errors: { "contact.email": "Address not accepted" },
      }),
    );
    render(<ProfileForm />);
    fillContact();
    save();
    expect(await screen.findByText("Address not accepted")).toBeTruthy();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});

describe("AC-5 a checked profile is kept as a draft on this device", () => {
  test("FR-TLR-1 not stored on the server: says draft, keeps it on the device", async () => {
    vi.stubGlobal("fetch", reply(200, { ok: true, persisted: false }));
    render(<ProfileForm />);
    fillContact();
    save();
    expect(await screen.findByText(/draft on this device only/i)).toBeTruthy();
    expect(screen.queryByText(/saved to your account/i)).toBeNull();
    expect(
      JSON.parse(window.localStorage.getItem(KEY) ?? "null"),
    ).toMatchObject({ contact: { full_name: "Jordan Demo" } });
  });

  test("FR-TLR-1 stored on the server: says saved to your account", async () => {
    vi.stubGlobal("fetch", reply(200, { ok: true, persisted: true }));
    render(<ProfileForm />);
    fillContact();
    save();
    expect(await screen.findByText(/saved to your account/i)).toBeTruthy();
  });

  test("FR-TLR-1 a saved draft fills the form on load", async () => {
    window.localStorage.setItem(KEY, JSON.stringify(saved));
    render(<ProfileForm />);
    await waitFor(() =>
      expect(
        (screen.getByLabelText("Full name") as HTMLInputElement).value,
      ).toBe("Jordan Demo"),
    );
    expect((screen.getByLabelText("Company") as HTMLInputElement).value).toBe(
      "Fictional Robotics Inc",
    );
  });

  test("FR-TLR-1 Clear draft empties the form and the device copy", async () => {
    window.localStorage.setItem(KEY, JSON.stringify(saved));
    render(<ProfileForm />);
    await waitFor(() =>
      expect(
        (screen.getByLabelText("Full name") as HTMLInputElement).value,
      ).toBe("Jordan Demo"),
    );
    fireEvent.click(screen.getByRole("button", { name: /clear draft/i }));
    expect((screen.getByLabelText("Full name") as HTMLInputElement).value).toBe(
      "",
    );
    expect(screen.queryByLabelText("Company")).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  test("FR-TLR-1 blocked storage still checks the profile and says so", async () => {
    vi.stubGlobal("fetch", reply(200, { ok: true, persisted: false }));
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    render(<ProfileForm />);
    fillContact();
    save();
    expect(await screen.findByText(/blocks keeping a draft/i)).toBeTruthy();
  });

  test("FR-TLR-1 a network failure says it could not check", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    render(<ProfileForm />);
    fillContact();
    save();
    expect(await screen.findByText(/couldn't check/i)).toBeTruthy();
  });
});

describe("AC-6 the form is locked while saving", () => {
  test("FR-TLR-1 inputs are disabled until the server answers", async () => {
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => (answer = resolve))),
    );
    render(<ProfileForm />);
    fillContact();
    save();
    await waitFor(() =>
      expect(
        (screen.getByLabelText("Full name") as HTMLInputElement).matches(
          ":disabled",
        ),
      ).toBe(true),
    );
    await act(async () =>
      answer(Response.json({ ok: true, persisted: false })),
    );
    expect(
      (screen.getByLabelText("Full name") as HTMLInputElement).matches(
        ":disabled",
      ),
    ).toBe(false);
  });
});

describe("AC-7 adding and removing entries", () => {
  test("FR-TLR-1 Add job shows its boxes and Remove takes them away", () => {
    render(<ProfileForm />);
    fireEvent.click(screen.getByRole("button", { name: "Add job" }));
    fireEvent.click(screen.getByRole("button", { name: "Add school" }));
    fireEvent.click(screen.getByRole("button", { name: "Add link" }));
    type("Company", "Fictional Robotics Inc");
    type("School", "Northeastern University");
    type("Web address", "https://demo.example.com");
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(3);
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[2]!);
    expect(screen.queryByLabelText("Company")).toBeNull();
  });
});

describe("FR-TLR-1 saved to the student's account", () => {
  const account = (
    loaded: AccountProfile = { kind: "ok", profile: saved as Profile },
    token: string | null = "acc-token",
  ) =>
    ({
      load: vi.fn(async () => loaded),
      accessToken: vi.fn(async () => token),
    }) satisfies ProfileAccount;
  const nameBox = () => screen.getByLabelText("Full name") as HTMLInputElement;

  test("FR-TLR-1 the saved profile fills the form when there's no draft on this device", async () => {
    const acc = account();
    render(<ProfileForm account={acc} />);
    await waitFor(() => expect(nameBox().value).toBe("Jordan Demo"));
    expect((screen.getByLabelText("Company") as HTMLInputElement).value).toBe(
      "Fictional Robotics Inc",
    );
  });

  test("FR-TLR-1 an unsaved draft on this device wins over the saved profile", async () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({
        ...saved,
        contact: { ...saved.contact, full_name: "Draft Name" },
      }),
    );
    render(<ProfileForm account={account()} />);
    await waitFor(() => expect(nameBox().value).toBe("Draft Name"));
  });

  test("FR-TLR-1 Save sends the student's token and says saved to your account", async () => {
    const fetch = reply(200, { ok: true, persisted: true, profile_version: 2 });
    vi.stubGlobal("fetch", fetch);
    window.localStorage.setItem(KEY, JSON.stringify(saved));
    render(<ProfileForm account={account()} />);
    await waitFor(() => expect(nameBox().value).toBe("Jordan Demo"));
    save();
    expect(await screen.findByText(/saved to your account/i)).toBeTruthy();
    const init = (fetch.mock.calls[0] as unknown[] | undefined)?.[1] as
      RequestInit | undefined;
    expect(new Headers(init?.headers).get("authorization")).toBe(
      "Bearer acc-token",
    );
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  test("FR-TLR-1 signed out: keeps the draft on this device and says to sign in", async () => {
    vi.stubGlobal("fetch", reply(401, { error: "unauthorized" }));
    render(<ProfileForm account={account({ kind: "signed-out" }, null)} />);
    fillContact();
    save();
    expect(await screen.findByText(/sign in to save/i)).toBeTruthy();
    expect(
      JSON.parse(window.localStorage.getItem(KEY) ?? "null"),
    ).toMatchObject({ contact: { full_name: "Jordan Demo" } });
  });

  test("FR-TLR-1 the button says Save profile", () => {
    render(<ProfileForm />);
    expect(screen.getByRole("button", { name: "Save profile" })).toBeTruthy();
  });
});

describe("FR-TLR-1 Save gives clear feedback (#132)", () => {
  test("FR-TLR-1 after saving to the account the button says Saved, and an edit turns it back", async () => {
    vi.stubGlobal("fetch", reply(200, { ok: true, persisted: true }));
    render(<ProfileForm />);
    fillContact();
    save();
    expect(await screen.findByRole("button", { name: "Saved" })).toBeTruthy();
    type("Full name", "Jordan Demo Two");
    expect(screen.getByRole("button", { name: "Save profile" })).toBeTruthy();
  });

  test("FR-TLR-1 the save message sits right under the Save button, above Clear draft", async () => {
    vi.stubGlobal("fetch", reply(200, { ok: true, persisted: true }));
    render(<ProfileForm />);
    fillContact();
    save();
    const button = await screen.findByRole("button", { name: "Saved" });
    const status = screen.getByRole("status");
    const clear = screen.getByRole("button", { name: "Clear draft" });
    expect(status.textContent).toBe("Saved to your account.");
    expect(button.nextElementSibling).toBe(status);
    expect(
      status.compareDocumentPosition(clear) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  test("FR-TLR-1 a failed save is an alert, not quiet grey text", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    render(<ProfileForm />);
    fillContact();
    save();
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Couldn't check your profile. Check your connection and try again.",
      ),
    );
    // The status region stays in the page, so a later "Saved" is read out.
    expect(screen.getByRole("status").textContent).toBe("");
  });
});
