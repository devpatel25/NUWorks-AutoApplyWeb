"use client";

import type { PairingScreenStore } from "@/lib/pairing-screen-store";

type Props = {
  store: PairingScreenStore | null;
  /** This site's address, for the agent's --api-url. */
  origin: string;
  navigate: (path: string) => void;
};

// FR-ONB-3 red-test stub.
export function PairingView({ store, origin, navigate }: Props) {
  void store;
  void origin;
  void navigate;
  return <p>Loading…</p>;
}
