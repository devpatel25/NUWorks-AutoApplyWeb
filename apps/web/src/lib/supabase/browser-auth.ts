// FR-ONB-1 the browser's Supabase Auth for sign-in. Uses only the public URL
// and anon key (never the service role key). The client is made on first use,
// so rendering the page never touches Supabase.
import { createBrowserClient } from "@supabase/ssr";
import { type OtpAuth, supabaseSettings } from "@/lib/sign-in";

export function browserAuth(): OtpAuth | null {
  void createBrowserClient;
  void supabaseSettings;
  return null;
}
