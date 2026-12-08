"use client";

import { useEffect } from "react";
import { registerServiceWorker } from "@/lib/register-service-worker";

// Registers only in production builds, so `next dev` hot reload is never served by a stale worker.
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV === "production")
      void registerServiceWorker(navigator);
  }, []);
  return null;
}
