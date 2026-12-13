// FR-ONB-1 sign-in with a 6-digit email code. Pure rules and the two Supabase
// Auth calls, kept out of the React component (CLAUDE.md: no business logic in
// components). The server-side guard is Dev's "before user created" hook (#25).
import { z } from "zod";

/** Where a student goes after signing in. The setup wizard (#10) starts with the profile. */
export const AFTER_SIGN_IN = "/profile";

/** The parts of a Supabase AuthError this module reads. */
export type AuthErrorLike = {
  message: string;
  code?: string | undefined;
  status?: number | undefined;
};

/** The two Supabase Auth calls sign-in needs, so tests can pass a fake. */
export type OtpAuth = {
  signInWithOtp(args: {
    email: string;
    options: { shouldCreateUser: boolean };
  }): Promise<{ error: AuthErrorLike | null }>;
  verifyOtp(args: {
    email: string;
    token: string;
    type: "email";
  }): Promise<{ error: AuthErrorLike | null }>;
};

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };
export type Sent = { ok: true; email: string } | { ok: false; error: string };
export type Verified = { ok: true } | { ok: false; error: string };

// Plain words only: messages never repeat the email or Supabase's raw text.
export const MESSAGES = {
  emailBlank: "Enter your @northeastern.edu email address.",
  emailDomain: "Use your @northeastern.edu email address.",
  code: "Enter the 6-digit code from the email.",
  rateLimited: "Too many tries. Wait a few minutes, then try again.",
  badCode:
    "That code is wrong or has expired. Check the email or send a new code.",
  offline:
    "Couldn't reach the sign-in service. Check your connection and try again.",
  failed: "Sign-in didn't work. Try again in a moment.",
  notSetUp: "Sign-in isn't set up on this server yet.",
} as const;

// Same rule as the auth hook: lower(email) like '%@northeastern.edu'.
const DOMAIN = "@northeastern.edu";
const NortheasternEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email())
  .refine((email) => email.endsWith(DOMAIN));

// Spaces are ignored, so a code copied as "123 456" still works.
const OtpCode = z
  .string()
  .transform((code) => code.replace(/\s+/g, ""))
  .pipe(z.string().regex(/^\d{6}$/));

export function checkEmail(raw: string): Checked<string> {
  if (raw.trim() === "") return { ok: false, error: MESSAGES.emailBlank };
  const parsed = NortheasternEmail.safeParse(raw);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: MESSAGES.emailDomain };
}

export function checkCode(raw: string): Checked<string> {
  const parsed = OtpCode.safeParse(raw);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: MESSAGES.code };
}

const RATE_LIMIT_CODES = new Set([
  "over_email_send_rate_limit",
  "over_request_rate_limit",
]);
const DOMAIN_CODES = new Set([
  "email_address_invalid",
  "email_address_not_authorized",
]);
const BAD_CODE_STATUSES = new Set([400, 401, 403, 404, 422]);

export function authMessage(
  step: "send" | "verify",
  error: AuthErrorLike,
): string {
  const { status, code } = error;
  if (status === 429 || (code && RATE_LIMIT_CODES.has(code))) {
    return MESSAGES.rateLimited;
  }
  // No HTTP status means the request never got an answer.
  if (!status) return MESSAGES.offline;
  if (step === "send") {
    // 403 is the "before user created" hook refusing the domain.
    if (status === 403 || (code && DOMAIN_CODES.has(code))) {
      return MESSAGES.emailDomain;
    }
    return MESSAGES.failed;
  }
  if (code === "otp_expired" || BAD_CODE_STATUSES.has(status)) {
    return MESSAGES.badCode;
  }
  return MESSAGES.failed;
}

export async function sendCode(auth: OtpAuth, rawEmail: string): Promise<Sent> {
  const email = checkEmail(rawEmail);
  if (!email.ok) return email;
  try {
    const { error } = await auth.signInWithOtp({
      email: email.value,
      options: { shouldCreateUser: true },
    });
    if (error) return { ok: false, error: authMessage("send", error) };
  } catch {
    return { ok: false, error: MESSAGES.offline };
  }
  return { ok: true, email: email.value };
}

export async function verifyCode(
  auth: OtpAuth,
  email: string,
  rawCode: string,
): Promise<Verified> {
  const code = checkCode(rawCode);
  if (!code.ok) return code;
  try {
    const { error } = await auth.verifyOtp({
      email,
      token: code.value,
      type: "email",
    });
    if (error) return { ok: false, error: authMessage("verify", error) };
  } catch {
    return { ok: false, error: MESSAGES.offline };
  }
  return { ok: true };
}

/** The public Supabase settings, or null when either is missing. */
export function supabaseSettings(env: {
  url: string | undefined;
  anonKey: string | undefined;
}): { url: string; anonKey: string } | null {
  const url = env.url?.trim();
  const anonKey = env.anonKey?.trim();
  return url && anonKey ? { url, anonKey } : null;
}
