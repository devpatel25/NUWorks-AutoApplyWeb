// FR-ONB-2 setup step "install the PWA": the service worker shell and its registration (issue #8).
// Push handling (FR-APR-1) lands in a later issue; this only proves the shell installs and takes control.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { expect, test, vi } from "vitest";
import { registerServiceWorker } from "../src/lib/register-service-worker";

test("registers /sw.js at the root scope, bypassing the HTTP cache for updates", async () => {
  const register = vi.fn().mockResolvedValue({});
  expect(await registerServiceWorker({ serviceWorker: { register } })).toBe(
    true,
  );
  expect(register).toHaveBeenCalledExactlyOnceWith("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  });
});

test("does nothing in a browser without service worker support", async () => {
  expect(await registerServiceWorker({})).toBe(false);
});

test("a failed registration resolves false instead of crashing the page", async () => {
  const register = vi.fn().mockRejectedValue(new Error("blocked"));
  expect(await registerServiceWorker({ serviceWorker: { register } })).toBe(
    false,
  );
});

type Listener = (event: { waitUntil(p: Promise<unknown>): void }) => void;

function loadServiceWorker() {
  const listeners = new Map<string, Listener>();
  const self = {
    skipWaiting: vi.fn().mockResolvedValue(undefined),
    clients: { claim: vi.fn().mockResolvedValue(undefined) },
    addEventListener: (type: string, fn: Listener) => listeners.set(type, fn),
  };
  const source = readFileSync(
    fileURLToPath(new URL("../public/sw.js", import.meta.url)),
    "utf8",
  );
  runInNewContext(source, { self });
  return { self, listeners };
}

test("a new service worker activates at once and takes control of open pages", () => {
  const { self, listeners } = loadServiceWorker();
  const waited: Promise<unknown>[] = [];
  const event = { waitUntil: (p: Promise<unknown>) => void waited.push(p) };

  listeners.get("install")?.(event);
  listeners.get("activate")?.(event);

  expect(self.skipWaiting).toHaveBeenCalledOnce();
  expect(self.clients.claim).toHaveBeenCalledOnce();
  expect(waited).toHaveLength(2);
});
