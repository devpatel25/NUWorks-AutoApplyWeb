import type { Metadata } from "next";
import { FeedScreen } from "@/components/feed-screen";
import { AppNav } from "@/components/app-nav";
import { LaptopStatusScreen } from "@/components/laptop-status-screen";

export const metadata: Metadata = { title: "Feed · NUworks Auto-Apply" };

// FR-APR-2 the feed: matching NUworks postings, best match first, under a
// line about the student's laptop (FR-AGT-6).
export default function FeedPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 p-6">
      <AppNav current="/feed" />
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Your feed</h1>
        <p className="text-muted-foreground">
          New NUworks postings that match your profile. Tailor the ones worth
          it; nothing is submitted until you approve it.
        </p>
      </div>
      <LaptopStatusScreen />
      <FeedScreen />
    </main>
  );
}
