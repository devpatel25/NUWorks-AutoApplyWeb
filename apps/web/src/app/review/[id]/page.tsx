import type { Metadata } from "next";
import Link from "next/link";
import { ReviewScreen } from "@/components/review-screen";

export const metadata: Metadata = { title: "Review · NUworks Auto-Apply" };

// FR-APR-2 / FR-APR-3 one application: the posting next to its documents, with
// Approve and Skip. Nothing is submitted without this Approve.
export default async function ReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-6 p-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Review and approve
        </h1>
        <p className="text-muted-foreground">
          Check the posting and every document. Approve sends exactly these
          versions to your laptop, which then submits on NUworks.
        </p>
        <Link
          href="/applications"
          className="text-sm underline underline-offset-4"
        >
          Back to your applications
        </Link>
      </div>
      <ReviewScreen applicationId={id} />
    </main>
  );
}
