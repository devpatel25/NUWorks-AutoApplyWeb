// FR-ONB-1 the browser's Supabase Auth: public settings only, made on first use.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const auth = {
  signInWithOtp: vi.fn(async () => ({ error: null })),
  verifyOtp: vi.fn(async () => ({ error: null })),
};
const createBrowserClient = vi.fn(() => ({ auth }));
vi.mock("@supabase/ssr", () => ({ createBrowserClient }));

const { browserAuth } = await import("../src/lib/supabase/browser-auth");

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());

describe("FR-ONB-1 browserAuth", () => {
  test("FR-ONB-1 without the public settings there is no auth", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserAuth()).toBeNull();
    expect(createBrowserClient).not.toHaveBeenCalled();
  });

  test("FR-ONB-1 makes one client on first use, with the public settings", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://demo.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public-anon-key");
    const otp = browserAuth();
    expect(otp).not.toBeNull();
    expect(createBrowserClient).not.toHaveBeenCalled();

    const send = {
      email: "jordan.demo@northeastern.edu",
      options: { shouldCreateUser: true },
    };
    const check = {
      email: "jordan.demo@northeastern.edu",
      token: "123456",
      type: "email" as const,
    };
    await otp?.signInWithOtp(send);
    await otp?.verifyOtp(check);

    expect(createBrowserClient).toHaveBeenCalledExactlyOnceWith(
      "https://demo.supabase.co",
      "public-anon-key",
    );
    expect(auth.signInWithOtp).toHaveBeenCalledExactlyOnceWith(send);
    expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith(check);
  });
});
