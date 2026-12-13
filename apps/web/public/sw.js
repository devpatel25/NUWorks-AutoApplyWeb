// Service worker shell (FR-ONB-2): makes the app installable and takes control at once.
// Push notifications (FR-APR-1) are added here in a later issue. No offline caching yet, so
// students never see stale approvals.

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});
