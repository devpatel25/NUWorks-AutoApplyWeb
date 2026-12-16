import type { Metadata } from "next";
import Link from "next/link";
import { ProjectsScreen } from "@/components/projects-screen";

export const metadata: Metadata = {
  title: "Projects · NUworks Auto-Apply",
};

// FR-TLR-8 the projects your documents may use: ticked GitHub repos and your
// own entries for work that isn't on GitHub.
export default function ProjectsPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 p-6">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Your projects</h1>
        <p className="text-muted-foreground">
          Your laptop builds work samples and resume projects only from the ones
          you tick here.
        </p>
        <div className="flex gap-4 text-sm">
          <Link href="/setup" className="underline underline-offset-4">
            Back to setup
          </Link>
          <Link href="/profile" className="underline underline-offset-4">
            Your profile
          </Link>
        </div>
      </div>
      <ProjectsScreen />
    </main>
  );
}
