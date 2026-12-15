import type { Metadata } from "next";
import Link from "next/link";
import { ApplicationsScreen } from "@/components/applications-screen";

export const metadata: Metadata = {
  title: "Applications · NUworks Auto-Apply",
};

// FR-ANL-1 every application past the feed, with its status and dates.
export default function ApplicationsPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 p-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Your applications
        </h1>
        <p className="text-muted-foreground">
          Everything you tailored, approved or submitted, and where it stands.
        </p>
        <div className="flex gap-4 text-sm">
          <Link href="/feed" className="underline underline-offset-4">
            Back to your feed
          </Link>
          <Link href="/analytics" className="underline underline-offset-4">
            See your analytics
          </Link>
        </div>
      </div>
      <ApplicationsScreen />
    </main>
  );
}
