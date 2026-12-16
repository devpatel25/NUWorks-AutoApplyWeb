import type { Metadata } from "next";
import { ProfileScreen } from "@/components/profile-screen";
import { AppNav } from "@/components/app-nav";
import { TranscriptScreen } from "@/components/transcript-screen";

export const metadata: Metadata = {
  title: "Your profile · NUworks Auto-Apply",
};

// FR-TLR-1: the "base resume" every tailored document is built from, and
// FR-TLR-9: whether the student's transcript is ready.
export default function ProfilePage() {
  return (
    <main className="mx-auto max-w-xl space-y-6 p-6">
      <AppNav current="/profile" />
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Your profile</h1>
        <p className="text-muted-foreground">
          Your tailored resumes and cover letters only use what you write here,
          so keep it accurate.
        </p>
      </div>
      <ProfileScreen />
      <TranscriptScreen />
    </main>
  );
}
