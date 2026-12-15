import type { Metadata } from "next";
import Link from "next/link";
import { FiltersScreen } from "@/components/filters-screen";

export const metadata: Metadata = {
  title: "Filters · NUworks Auto-Apply",
};

// FR-ONB-4 the student's own filters: how far back, what to skip, how often
// the laptop checks, and quiet hours.
export default function FiltersPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 p-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Your filters</h1>
        <p className="text-muted-foreground">
          Your laptop uses these when it looks for new NUworks postings.
        </p>
        <div className="flex gap-4 text-sm">
          <Link href="/setup" className="underline underline-offset-4">
            Back to setup
          </Link>
          <Link href="/feed" className="underline underline-offset-4">
            Go to your feed
          </Link>
        </div>
      </div>
      <FiltersScreen />
    </main>
  );
}
