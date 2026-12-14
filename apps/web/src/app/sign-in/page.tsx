import type { Metadata } from "next";
import { SignInScreen } from "@/components/sign-in-screen";

export const metadata: Metadata = { title: "Sign in · NUworks Auto-Apply" };

// FR-ONB-1 sign-in page: email, then the 6-digit code from that email.
export default function SignInPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-muted-foreground">
          Enter your @northeastern.edu email. We&apos;ll email you a 6-digit
          code to type in here, so you stay in this app.
        </p>
      </div>
      <SignInScreen />
    </main>
  );
}
