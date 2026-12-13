import type { Metadata } from "next";
import { SetupScreen } from "@/components/setup-screen";

export const metadata: Metadata = { title: "Setup · NUworks Auto-Apply" };

// FR-ONB-2 setup wizard: one step at a time, resumes where you left off.
export default function SetupPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 p-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Set up</h1>
        <p className="text-muted-foreground">
          A few one-time steps. Your progress is saved, so you can stop and come
          back.
        </p>
      </div>
      <SetupScreen />
    </main>
  );
}
