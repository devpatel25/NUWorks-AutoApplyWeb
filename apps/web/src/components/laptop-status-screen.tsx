"use client";

import { useState } from "react";
import { LaptopStatusBanner } from "@/components/laptop-status-banner";
import { browserLaptopStore } from "@/lib/supabase/laptop-store";

// FR-AGT-6 wires the laptop banner to the student's Supabase account.
export function LaptopStatusScreen() {
  const [store] = useState(browserLaptopStore);
  return <LaptopStatusBanner store={store} />;
}
