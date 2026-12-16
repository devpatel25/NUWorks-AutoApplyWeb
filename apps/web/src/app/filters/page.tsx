import type { Metadata } from "next";
import Link from "next/link";
import { AppNav } from "@/components/app-nav";
import { FiltersScreen } from "@/components/filters-screen";

export const metadata: Metadata = {
  title: "Filters · NUworks Auto-Apply",
};

// FR-ONB-4 the student's own filters: how far back, what to skip, how often
// the laptop checks, and quiet hours.
export default function FiltersPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 p-6">
      <AppNav current="/filters" />
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Your filters</h1>
        <p className="text-muted-foreground">
          Your laptop uses these when it looks for new NUworks postings.
        </p>
        <Link href="/setup" className="text-sm underline underline-offset-4">
          Back to setup
        </Link>
      </div>
      <FiltersScreen />
    </main>
  );
}
