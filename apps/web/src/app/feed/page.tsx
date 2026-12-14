import type { Metadata } from "next";

export const metadata: Metadata = { title: "Feed · NUworks Auto-Apply" };

// FR-ONB-2 where finished setup lands. ponytail: the real feed of matching
// postings (FR-APR-2) replaces this page in W3 (#57).
export default function FeedPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-3xl font-semibold tracking-tight">Your feed</h1>
      <p className="text-muted-foreground">
        Setup is done. Matching NUworks postings will show here once your laptop
        agent finishes its first check.
      </p>
    </main>
  );
}
