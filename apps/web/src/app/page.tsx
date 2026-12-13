import Link from "next/link";
import { Button } from "@/components/ui/button";

// Landing page: what the product does, and the way in (FR-ONB-1).
export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          NUworks Auto-Apply
        </h1>
        <p className="text-muted-foreground">
          Approval-gated auto-submit: your laptop finds and tailors NUworks
          postings, and nothing is submitted until you approve that application
          on your phone.
        </p>
      </div>
      <Button size="lg" asChild>
        <Link href="/sign-in">Sign in with your @northeastern.edu email</Link>
      </Button>
    </main>
  );
}
