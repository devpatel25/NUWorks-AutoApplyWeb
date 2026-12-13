"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SignInForm } from "@/components/sign-in-form";
import { AFTER_SIGN_IN } from "@/lib/sign-in";
import { browserAuth } from "@/lib/supabase/browser-auth";

// FR-ONB-1 wires the form to the real Supabase Auth and the next page.
export function SignInScreen() {
  const router = useRouter();
  const [auth] = useState(browserAuth);
  return (
    <SignInForm auth={auth} onSignedIn={() => router.replace(AFTER_SIGN_IN)} />
  );
}
