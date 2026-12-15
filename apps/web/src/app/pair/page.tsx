import type { Metadata } from "next";
import Link from "next/link";
import { PairingScreen } from "@/components/pairing-screen";
import { AppNav } from "@/components/app-nav";

export const metadata: Metadata = {
  title: "Pair your laptop · NUworks Auto-Apply",
};

// FR-ONB-3 pair the laptop agent with a one-time code, and manage laptops.
export default function PairPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 p-6">
      <AppNav current="/pair" />
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Pair your laptop
        </h1>
        <p className="text-muted-foreground">
          The agent on your laptop signs in to NUworks and does the applying.
          Your NUworks password and session never leave your laptop.
        </p>
        <Link href="/setup" className="text-sm underline underline-offset-4">
          Back to setup
        </Link>
      </div>
      <PairingScreen />
    </main>
  );
}
