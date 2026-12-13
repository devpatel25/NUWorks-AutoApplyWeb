// @vitest-environment jsdom
// FR-ONB-1 the sign-in screen in a simulated browser: email step, code step,
// errors, resend, and the buttons locked while Supabase answers. Supabase Auth
// is a fake; fictional email only.
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { SignInForm } from "../src/components/sign-in-form";
import { type AuthErrorLike, MESSAGES, type OtpAuth } from "../src/lib/sign-in";

const EMAIL = "jordan.demo@northeastern.edu";

function fakeAuth(verifyError: AuthErrorLike | null = null) {
  return {
    signInWithOtp: vi.fn(async () => ({ error: null })),
    verifyOtp: vi.fn(async () => ({ error: verifyError })),
  } satisfies OtpAuth;
}

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: RegExp) =>
  fireEvent.click(screen.getByRole("button", { name }));

async function reachCodeStep() {
  type(/northeastern email/i, ` ${EMAIL.toUpperCase()} `);
  click(/send code/i);
  await screen.findByLabelText(/6-digit code/i);
}

afterEach(cleanup);

describe("FR-ONB-1 sign-in screen", () => {
  test("FR-ONB-1 a non-Northeastern email shows an error and sends nothing", async () => {
    const auth = fakeAuth();
    render(<SignInForm auth={auth} onSignedIn={vi.fn()} />);
    type(/northeastern email/i, "someone@gmail.com");
    click(/send code/i);
    expect(await screen.findByText(MESSAGES.emailDomain)).toBeTruthy();
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  test("FR-ONB-1 a good email sends the code and asks for it", async () => {
    const auth = fakeAuth();
    render(<SignInForm auth={auth} onSignedIn={vi.fn()} />);
    await reachCodeStep();
    expect(auth.signInWithOtp).toHaveBeenCalledExactlyOnceWith({
      email: EMAIL,
      options: { shouldCreateUser: true },
    });
    expect(screen.getByText(EMAIL)).toBeTruthy();
  });

  test("FR-ONB-1 the right code signs in", async () => {
    const auth = fakeAuth();
    const onSignedIn = vi.fn();
    render(<SignInForm auth={auth} onSignedIn={onSignedIn} />);
    await reachCodeStep();
    type(/6-digit code/i, "123 456");
    click(/sign in/i);
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledOnce());
    expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({
      email: EMAIL,
      token: "123456",
      type: "email",
    });
  });

  test("FR-ONB-1 a wrong code shows an error and does not sign in", async () => {
    const auth = fakeAuth({ message: "x", status: 403, code: "otp_expired" });
    const onSignedIn = vi.fn();
    render(<SignInForm auth={auth} onSignedIn={onSignedIn} />);
    await reachCodeStep();
    type(/6-digit code/i, "999999");
    click(/sign in/i);
    expect(await screen.findByText(MESSAGES.badCode)).toBeTruthy();
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  test("FR-ONB-1 send a new code asks Supabase again", async () => {
    const auth = fakeAuth();
    render(<SignInForm auth={auth} onSignedIn={vi.fn()} />);
    await reachCodeStep();
    click(/send a new code/i);
    await waitFor(() => expect(auth.signInWithOtp).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/new code is on its way/i)).toBeTruthy();
  });

  test("FR-ONB-1 use a different email goes back to the email step", async () => {
    const auth = fakeAuth();
    render(<SignInForm auth={auth} onSignedIn={vi.fn()} />);
    await reachCodeStep();
    click(/use a different email/i);
    expect(await screen.findByLabelText(/northeastern email/i)).toBeTruthy();
    expect(screen.queryByLabelText(/6-digit code/i)).toBeNull();
  });

  test("FR-ONB-1 the form is locked while the code is being sent", async () => {
    let finish: (v: { error: null }) => void = () => {};
    const auth = fakeAuth();
    auth.signInWithOtp.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    render(<SignInForm auth={auth} onSignedIn={vi.fn()} />);
    type(/northeastern email/i, EMAIL);
    click(/send/i);
    await waitFor(() =>
      expect(
        (screen.getByLabelText(/northeastern email/i) as HTMLInputElement)
          .disabled,
      ).toBe(true),
    );
    expect(
      (screen.getByRole("button", { name: /send/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    finish({ error: null });
    await screen.findByLabelText(/6-digit code/i);
  });

  test("FR-ONB-1 without Supabase settings the screen says so", () => {
    render(<SignInForm auth={null} onSignedIn={vi.fn()} />);
    expect(screen.getByText(MESSAGES.notSetUp)).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /send code/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});
