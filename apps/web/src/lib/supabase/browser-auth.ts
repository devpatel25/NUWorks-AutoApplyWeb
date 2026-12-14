// FR-ONB-1 the browser's Supabase Auth for sign-in. Uses only the public URL
// and anon key (never the service role key). The client is made on first use,
// so rendering the page never touches Supabase. @supabase/ssr keeps the session
// in cookies, so server routes can read it later.
import { createBrowserClient } from "@supabase/ssr";
import { type OtpAuth, supabaseSettings } from "@/lib/sign-in";

export function browserAuth(): OtpAuth | null {
  // Written out in full so Next.js inlines them into the browser bundle.
  const settings = supabaseSettings({
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!settings) return null;
  let client: ReturnType<typeof createBrowserClient> | undefined;
  const auth = () =>
    (client ??= createBrowserClient(settings.url, settings.anonKey)).auth;
  return {
    signInWithOtp: (args) => auth().signInWithOtp(args),
    verifyOtp: (args) => auth().verifyOtp(args),
  };
}
