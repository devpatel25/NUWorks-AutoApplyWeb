// FR-ONB-1 sign-in rules: the email and code checks, the two Supabase Auth
// calls and the plain-language error messages.
import { describe, expect, test, vi } from "vitest";
import {
  type AuthErrorLike,
  MESSAGES,
  type OtpAuth,
  authMessage,
  checkCode,
  checkEmail,
  sendCode,
  supabaseSettings,
  verifyCode,
} from "../src/lib/sign-in";

function fakeAuth(
  sendError: AuthErrorLike | null = null,
  verifyError: AuthErrorLike | null = null,
) {
  return {
    signInWithOtp: vi.fn(async () => ({ error: sendError })),
    verifyOtp: vi.fn(async () => ({ error: verifyError })),
  } satisfies OtpAuth;
}

describe("FR-ONB-1 email check", () => {
  test.each([
    ["jordan.demo@northeastern.edu", "jordan.demo@northeastern.edu"],
    ["  Jordan.D@NorthEastern.EDU ", "jordan.d@northeastern.edu"],
    ["a.b+co-op@northeastern.edu", "a.b+co-op@northeastern.edu"],
  ])("FR-ONB-1 accepts %j as %j", (raw, email) => {
    expect(checkEmail(raw)).toEqual({ ok: true, value: email });
  });

  test.each(["", "   "])("FR-ONB-1 blank %j asks for the email", (raw) => {
    expect(checkEmail(raw)).toEqual({ ok: false, error: MESSAGES.emailBlank });
  });

  test.each([
    "someone@gmail.com",
    "someone@mail.northeastern.edu",
    "someone@evilnortheastern.edu",
    "someone@northeastern.edu.evil.com",
    "@northeastern.edu",
    "a@b@northeastern.edu",
    "a b@northeastern.edu",
    "northeastern.edu",
    `${"a".repeat(250)}@northeastern.edu`,
  ])("FR-ONB-1 refuses %j", (raw) => {
    expect(checkEmail(raw)).toEqual({
      ok: false,
      error: MESSAGES.emailDomain,
    });
  });
});

describe("FR-ONB-1 code check", () => {
  test.each([
    ["123456", "123456"],
    [" 123 456 ", "123456"],
    ["000000", "000000"],
  ])("FR-ONB-1 accepts %j as %j", (raw, code) => {
    expect(checkCode(raw)).toEqual({ ok: true, value: code });
  });

  test.each(["", "12345", "1234567", "12345a", "abcdef", "12-456"])(
    "FR-ONB-1 refuses %j",
    (raw) => {
      expect(checkCode(raw)).toEqual({ ok: false, error: MESSAGES.code });
    },
  );
});

describe("FR-ONB-1 sendCode", () => {
  test("FR-ONB-1 a non-Northeastern email never reaches Supabase", async () => {
    const auth = fakeAuth();
    expect(await sendCode(auth, "someone@gmail.com")).toEqual({
      ok: false,
      error: MESSAGES.emailDomain,
    });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  test("FR-ONB-1 sends the code to the cleaned-up address", async () => {
    const auth = fakeAuth();
    expect(await sendCode(auth, " Jordan.Demo@Northeastern.edu ")).toEqual({
      ok: true,
      email: "jordan.demo@northeastern.edu",
    });
    expect(auth.signInWithOtp).toHaveBeenCalledExactlyOnceWith({
      email: "jordan.demo@northeastern.edu",
      options: { shouldCreateUser: true },
    });
  });

  test("FR-ONB-1 a Supabase error comes back as a plain message", async () => {
    const auth = fakeAuth({
      message: "email rate limit exceeded",
      status: 429,
      code: "over_email_send_rate_limit",
    });
    expect(await sendCode(auth, "jordan.demo@northeastern.edu")).toEqual({
      ok: false,
      error: MESSAGES.rateLimited,
    });
  });

  test("FR-ONB-1 a network failure comes back as a plain message", async () => {
    const auth = fakeAuth();
    auth.signInWithOtp.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await sendCode(auth, "jordan.demo@northeastern.edu")).toEqual({
      ok: false,
      error: MESSAGES.offline,
    });
  });
});

describe("FR-ONB-1 verifyCode", () => {
  test("FR-ONB-1 a malformed code never reaches Supabase", async () => {
    const auth = fakeAuth();
    expect(
      await verifyCode(auth, "jordan.demo@northeastern.edu", "12345"),
    ).toEqual({
      ok: false,
      error: MESSAGES.code,
    });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  test("FR-ONB-1 checks the code as an email OTP", async () => {
    const auth = fakeAuth();
    expect(
      await verifyCode(auth, "jordan.demo@northeastern.edu", " 123 456 "),
    ).toEqual({ ok: true });
    expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({
      email: "jordan.demo@northeastern.edu",
      token: "123456",
      type: "email",
    });
  });

  test("FR-ONB-1 a wrong or expired code says so", async () => {
    const auth = fakeAuth(null, {
      message: "Token has expired or is invalid",
      status: 403,
      code: "otp_expired",
    });
    expect(
      await verifyCode(auth, "jordan.demo@northeastern.edu", "123456"),
    ).toEqual({ ok: false, error: MESSAGES.badCode });
  });

  test("FR-ONB-1 a network failure comes back as a plain message", async () => {
    const auth = fakeAuth();
    auth.verifyOtp.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(
      await verifyCode(auth, "jordan.demo@northeastern.edu", "123456"),
    ).toEqual({ ok: false, error: MESSAGES.offline });
  });
});

describe("FR-ONB-1 authMessage", () => {
  const err = (status?: number, code?: string): AuthErrorLike => ({
    message: "raw message from jordan.demo@northeastern.edu",
    status,
    code,
  });

  test.each([
    ["send", err(429, "over_email_send_rate_limit"), MESSAGES.rateLimited],
    ["send", err(429, "over_request_rate_limit"), MESSAGES.rateLimited],
    ["verify", err(429), MESSAGES.rateLimited],
    ["send", err(403), MESSAGES.emailDomain],
    ["send", err(422, "email_address_invalid"), MESSAGES.emailDomain],
    ["send", err(422, "email_address_not_authorized"), MESSAGES.emailDomain],
    ["verify", err(403, "otp_expired"), MESSAGES.badCode],
    ["verify", err(400), MESSAGES.badCode],
    ["send", err(0), MESSAGES.offline],
    ["send", err(undefined), MESSAGES.offline],
    ["send", err(500, "unexpected_failure"), MESSAGES.failed],
    ["verify", err(500), MESSAGES.failed],
  ] as const)("FR-ONB-1 %s %o → %j", (step, error, message) => {
    expect(authMessage(step, error)).toBe(message);
  });

  test("FR-ONB-1 messages never repeat Supabase's text or the email", () => {
    for (const message of Object.values(MESSAGES)) {
      expect(message).not.toMatch(/jordan|raw message/);
    }
  });
});

describe("FR-ONB-1 supabaseSettings", () => {
  test("FR-ONB-1 returns the URL and public key when both are set", () => {
    expect(
      supabaseSettings({ url: "https://abc.supabase.co", anonKey: "public" }),
    ).toEqual({ url: "https://abc.supabase.co", anonKey: "public" });
  });

  test.each([
    [undefined, "public"],
    ["https://abc.supabase.co", undefined],
    ["", "public"],
    ["https://abc.supabase.co", "  "],
  ])("FR-ONB-1 url=%j key=%j means not set up", (url, anonKey) => {
    expect(supabaseSettings({ url, anonKey })).toBeNull();
  });
});
