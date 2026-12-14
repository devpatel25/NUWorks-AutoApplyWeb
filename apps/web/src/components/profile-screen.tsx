"use client";

import { useState } from "react";
import { ProfileForm } from "@/components/profile-form";
import { browserProfileAccount } from "@/lib/supabase/profile-account";

// FR-TLR-1 wires the profile form to the student's Supabase account.
export function ProfileScreen() {
  const [account] = useState(browserProfileAccount);
  return <ProfileForm account={account} />;
}
