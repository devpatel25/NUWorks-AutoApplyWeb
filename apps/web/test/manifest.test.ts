// FR-ONB-2 setup step "install the PWA": the web app manifest makes the app installable (issue #8).
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import manifest from "../src/app/manifest";

const m = manifest();
const publicDir = fileURLToPath(new URL("../public", import.meta.url));

test("the manifest opens the app full-screen at the root", () => {
  expect(m.name).toBe("NUworks Auto-Apply");
  expect(m.short_name).toBeTruthy();
  expect(m.short_name!.length).toBeLessThanOrEqual(12);
  expect(m.start_url).toBe("/");
  expect(m.scope).toBe("/");
  expect(m.display).toBe("standalone");
});

test("the installed app can rotate, so the review screen works in landscape", () => {
  expect(m.orientation).toBeUndefined();
});

test("theme and background colours are hex colours", () => {
  expect(m.theme_color).toMatch(/^#[0-9a-f]{6}$/i);
  expect(m.background_color).toMatch(/^#[0-9a-f]{6}$/i);
});

test("it has the 192px and 512px PNG icons browsers need to install, plus a maskable one", () => {
  const icons = m.icons ?? [];
  const has = (size: string, purpose: string) =>
    icons.some(
      (i) =>
        i.sizes === size &&
        i.type === "image/png" &&
        (i.purpose ?? "any") === purpose,
    );
  expect(has("192x192", "any")).toBe(true);
  expect(has("512x512", "any")).toBe(true);
  expect(has("512x512", "maskable")).toBe(true);
});

test("every icon file the manifest names exists in public/", () => {
  for (const icon of m.icons ?? []) {
    expect(icon.src.startsWith("/")).toBe(true);
    expect(existsSync(publicDir + icon.src), icon.src).toBe(true);
  }
});
