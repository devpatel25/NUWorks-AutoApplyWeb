"use client";

import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MESSAGES, type OtpAuth, sendCode, verifyCode } from "@/lib/sign-in";

type Props = {
  /** Supabase Auth, or null when the server has no Supabase settings. */
  auth: OtpAuth | null;
  onSignedIn: () => void;
};

// FR-ONB-1: email step, then code step. Rules live in lib/sign-in.ts.
export function SignInForm({ auth, onSignedIn }: Props) {
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    auth ? null : MESSAGES.notSetUp,
  );
  const [notice, setNotice] = useState<string | null>(null);
  // Locked while Supabase answers, and for good when it is not configured.
  const locked = busy || !auth;

  async function send(resend: boolean) {
    if (!auth) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await sendCode(auth, resend ? sentTo : email);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSentTo(result.email);
    setStep("code");
    if (resend) setNotice("A new code is on its way.");
  }

  async function verify() {
    if (!auth) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const result = await verifyCode(auth, sentTo, code);
    if (result.ok) {
      onSignedIn();
      return;
    }
    setBusy(false);
    setError(result.error);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void (step === "email" ? send(false) : verify());
  }

  function changeEmail() {
    setStep("email");
    setCode("");
    setError(null);
    setNotice(null);
  }

  return (
    <form className="space-y-4" onSubmit={onSubmit} noValidate>
      <div className="space-y-4">
        {step === "email" ? (
          <div className="space-y-2">
            <Label htmlFor="sign-in-email">Northeastern email</Label>
            <Input
              id="sign-in-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="you@northeastern.edu"
              value={email}
              disabled={locked}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "sign-in-error" : undefined}
            />
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              We sent a 6-digit code to <strong>{sentTo}</strong>.
            </p>
            <Label htmlFor="sign-in-code">6-digit code</Label>
            <Input
              id="sign-in-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={12}
              placeholder="123456"
              value={code}
              disabled={locked}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "sign-in-error" : undefined}
            />
          </div>
        )}

        <Button type="submit" size="lg" className="w-full" disabled={locked}>
          {step === "email"
            ? busy
              ? "Sending code…"
              : "Send code"
            : busy
              ? "Signing in…"
              : "Sign in"}
        </Button>

        {step === "code" && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={locked}
              onClick={() => send(true)}
            >
              Send a new code
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={locked}
              onClick={changeEmail}
            >
              Use a different email
            </Button>
          </div>
        )}
      </div>

      {error && (
        <p id="sign-in-error" role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
    </form>
  );
}
