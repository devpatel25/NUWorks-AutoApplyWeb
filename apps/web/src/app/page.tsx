import { Button } from "@/components/ui/button";

// Placeholder landing page. Sign-in (FR-ONB-1, issue #9) replaces the disabled button.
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
      <Button size="lg" disabled>
        Sign in with your @northeastern.edu email
      </Button>
      <p className="text-sm text-muted-foreground">Sign-in is coming soon.</p>
    </main>
  );
}
