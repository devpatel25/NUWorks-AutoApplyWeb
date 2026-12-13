// Registers the PWA service worker (FR-ONB-2). Kept out of the React component so it can be unit-tested.

type ServiceWorkerHost = {
  serviceWorker?: {
    register(url: string, options: RegistrationOptions): Promise<unknown>;
  };
};

export async function registerServiceWorker(
  nav: ServiceWorkerHost,
): Promise<boolean> {
  if (!nav.serviceWorker) return false;
  try {
    await nav.serviceWorker.register("/sw.js", {
      scope: "/",
      updateViaCache: "none",
    });
    return true;
  } catch {
    return false;
  }
}
