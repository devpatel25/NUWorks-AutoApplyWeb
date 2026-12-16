// FR-TLR-8 the projects page's data through Supabase, with a fake client
// standing in for supabase-js.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  browserProjectsStore,
  projectsStore,
} from "../src/lib/supabase/projects-store";

type Reply = { data: unknown; error: unknown };

// Each from() gets the next reply in order.
function fakeClient(replies: Reply[], session = true) {
  const calls: unknown[][] = [];
  let next = 0;
  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: session ? { user: { id: "u1" } } : null },
        error: null,
      })),
    },
    from: vi.fn((table: string) => {
      calls.push(["from", table]);
      const reply = replies[next++] ?? { data: null, error: "no reply" };
      const c = {
        select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
        eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
        order: (...a: unknown[]) => (calls.push(["order", ...a]), c),
        update: (...a: unknown[]) => (calls.push(["update", ...a]), c),
        insert: (...a: unknown[]) => (calls.push(["insert", ...a]), c),
        maybeSingle: () => (calls.push(["maybeSingle"]), c),
        then: (ok: (r: Reply) => unknown) => Promise.resolve(reply).then(ok),
      };
      return c;
    }),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const ROWS = [{ id: "p1", source: "manual", title: "A", ticked: true }];
const SUMMARY = {
  what_built: "Finds shared free time.",
  tech: ["React"],
  role: null,
  links: [],
};
const ok = (data: unknown): Reply => ({ data, error: null });
const NOW = "2026-12-15T12:00:00.000Z";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("FR-TLR-8 projectsStore.load", () => {
  test("FR-TLR-8 reads the GitHub username and every project row", async () => {
    const f = fakeClient([ok({ github_username: "octo" }), ok(ROWS)]);
    expect(await projectsStore(f.client).load()).toEqual({
      kind: "ok",
      username: "octo",
      rows: ROWS,
    });
    expect(f.calls).toEqual([
      ["from", "profiles"],
      ["select", "github_username"],
      ["eq", "user_id", "u1"],
      ["maybeSingle"],
      ["from", "project_sources"],
      ["select", "id, source, repo_full_name, title, summary, ticked"],
      ["eq", "user_id", "u1"],
      ["order", "title"],
    ]);
  });

  test("FR-TLR-8 no username yet is null", async () => {
    const f = fakeClient([ok({ github_username: null }), ok([])]);
    expect(await projectsStore(f.client).load()).toEqual({
      kind: "ok",
      username: null,
      rows: [],
    });
  });

  test("FR-TLR-8 signed out", async () => {
    const f = fakeClient([], false);
    expect(await projectsStore(f.client).load()).toEqual({
      kind: "signed-out",
    });
    expect(f.calls).toEqual([]);
  });

  test.each([
    [[{ data: null, error: "boom" }, ok(ROWS)]],
    [[ok({ github_username: "octo" }), { data: null, error: "boom" }]],
  ])("FR-TLR-8 a failed read is an error", async (replies) => {
    const f = fakeClient(replies);
    expect(await projectsStore(f.client).load()).toEqual({ kind: "error" });
  });
});

describe("FR-TLR-8 projectsStore writes", () => {
  test("FR-TLR-8 saveUsername updates the student's own profile row", async () => {
    const f = fakeClient([ok([{ user_id: "u1" }])]);
    expect(await projectsStore(f.client).saveUsername("octo")).toBe("ok");
    expect(f.calls).toEqual([
      ["from", "profiles"],
      ["update", { github_username: "octo" }],
      ["eq", "user_id", "u1"],
      ["select", "user_id"],
    ]);
  });

  test("FR-TLR-8 setTicked updates one row and its time", async () => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
    const f = fakeClient([ok([{ id: "p1" }])]);
    expect(await projectsStore(f.client).setTicked("p1", false)).toBe("ok");
    expect(f.calls).toEqual([
      ["from", "project_sources"],
      ["update", { ticked: false, updated_at: NOW }],
      ["eq", "id", "p1"],
      ["eq", "user_id", "u1"],
      ["select", "id"],
    ]);
  });

  test("FR-TLR-8 addManual inserts a ticked manual row", async () => {
    const f = fakeClient([ok([{ id: "p9" }])]);
    expect(await projectsStore(f.client).addManual("Scheduler", SUMMARY)).toBe(
      "ok",
    );
    expect(f.calls).toEqual([
      ["from", "project_sources"],
      [
        "insert",
        {
          user_id: "u1",
          source: "manual",
          title: "Scheduler",
          summary: SUMMARY,
          ticked: true,
        },
      ],
      ["select", "id"],
    ]);
  });

  test("FR-TLR-8 updateManual changes only a manual row", async () => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ["Date"] });
    const f = fakeClient([ok([{ id: "p1" }])]);
    expect(
      await projectsStore(f.client).updateManual("p1", "Scheduler", SUMMARY),
    ).toBe("ok");
    expect(f.calls).toEqual([
      ["from", "project_sources"],
      ["update", { title: "Scheduler", summary: SUMMARY, updated_at: NOW }],
      ["eq", "id", "p1"],
      ["eq", "user_id", "u1"],
      ["eq", "source", "manual"],
      ["select", "id"],
    ]);
  });

  test.each([
    ["an error", { data: null, error: "boom" }],
    ["no row changed", ok([])],
  ])("FR-TLR-8 %s is an error", async (_name, reply) => {
    const store = projectsStore(
      fakeClient([reply, reply, reply, reply]).client,
    );
    expect(await store.saveUsername(null)).toBe("error");
    const s2 = projectsStore(fakeClient([reply]).client);
    expect(await s2.setTicked("p1", true)).toBe("error");
    const s3 = projectsStore(fakeClient([reply]).client);
    expect(await s3.addManual("A", SUMMARY)).toBe("error");
    const s4 = projectsStore(fakeClient([reply]).client);
    expect(await s4.updateManual("p1", "A", SUMMARY)).toBe("error");
  });

  test("FR-TLR-8 every write needs a signed-in student", async () => {
    const f = fakeClient([], false);
    const store = projectsStore(f.client);
    expect(await store.saveUsername("octo")).toBe("signed-out");
    expect(await store.setTicked("p1", true)).toBe("signed-out");
    expect(await store.addManual("A", SUMMARY)).toBe("signed-out");
    expect(await store.updateManual("p1", "A", SUMMARY)).toBe("signed-out");
    expect(f.calls).toEqual([]);
  });
});

describe("FR-TLR-8 browserProjectsStore", () => {
  test("FR-TLR-8 null when Supabase isn't configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserProjectsStore()).toBeNull();
  });

  test("FR-TLR-8 a store when it is", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    const store = browserProjectsStore();
    expect(store).not.toBeNull();
    expect(Object.keys(store ?? {}).sort()).toEqual([
      "addManual",
      "load",
      "saveUsername",
      "setTicked",
      "updateManual",
    ]);
  });
});
