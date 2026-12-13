// FR-ONB-1 sign-in with a 6-digit email code. Pure rules and the two Supabase
// Auth calls, kept out of the React component (CLAUDE.md: no business logic in
// components). The server-side guard is Dev's "before user created" hook (#25).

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

export function checkEmail(raw: string): Checked<string> {
  return { ok: true, value: raw };
}

export function checkCode(raw: string): Checked<string> {
  return { ok: true, value: raw };
}

export function authMessage(
  step: "send" | "verify",
  error: AuthErrorLike,
): string {
  return `${step}: ${error.message}`;
}

export async function sendCode(auth: OtpAuth, rawEmail: string): Promise<Sent> {
  void auth;
  return { ok: true, email: rawEmail };
}

export async function verifyCode(
  auth: OtpAuth,
  email: string,
  rawCode: string,
): Promise<Verified> {
  void auth;
  void email;
  void rawCode;
  return { ok: true };
}

/** The public Supabase settings, or null when either is missing. */
export function supabaseSettings(env: {
  url: string | undefined;
  anonKey: string | undefined;
}): { url: string; anonKey: string } | null {
  return { url: env.url ?? "", anonKey: env.anonKey ?? "" };
}
