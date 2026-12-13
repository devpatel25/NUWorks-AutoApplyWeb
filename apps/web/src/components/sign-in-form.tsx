"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { OtpAuth } from "@/lib/sign-in";

type Props = {
  /** Supabase Auth, or null when the server has no Supabase settings. */
  auth: OtpAuth | null;
  onSignedIn: () => void;
};

export function SignInForm({ auth, onSignedIn }: Props) {
  void auth;
  void onSignedIn;
  return (
    <form className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="sign-in-email">Northeastern email</Label>
        <Input id="sign-in-email" type="email" />
      </div>
      <Button type="submit">Send code</Button>
    </form>
  );
}
