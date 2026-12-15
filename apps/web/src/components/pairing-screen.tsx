"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { PairingView } from "@/components/pairing-view";
import { browserPairingScreenStore } from "@/lib/supabase/pairing-screen-store";

// FR-ONB-3 wires the pairing screen to Supabase, the router and this site's
// address (for the agent's --api-url).
export function PairingScreen() {
  const router = useRouter();
  const [store] = useState(browserPairingScreenStore);
  const [origin, setOrigin] = useState("");
  // Read after mount, so the server and browser render the same first HTML.
  useEffect(() => setOrigin(window.location.origin), []);
  const navigate = useCallback(
    (path: string) => router.replace(path),
    [router],
  );
  return <PairingView store={store} origin={origin} navigate={navigate} />;
}
