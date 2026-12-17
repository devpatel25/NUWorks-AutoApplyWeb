import type { Metadata } from "next";
import { AppNav } from "@/components/app-nav";
import { AnalyticsScreen } from "@/components/analytics-screen";

export const metadata: Metadata = {
  title: "Analytics · NUworks Auto-Apply",
};

// FR-ANL-4 speed, interview rate, time saved and tracking coverage.
export default function AnalyticsPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 p-6">
      <AppNav current="/analytics" />
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Your analytics
        </h1>
        <p className="text-muted-foreground">
          How fast you apply, how often it leads to an interview, and the time
          it saves you. Based on your submitted applications.
        </p>
      </div>
      <AnalyticsScreen />
    </main>
  );
}
