// FR-TLR-9 the transcript flag through Supabase, with a fake client standing
// in for supabase-js.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  browserTranscriptStore,
  transcriptStore,
} from "../src/lib/supabase/transcript-store";

type Reply = { data: unknown; error: unknown };

function fakeClient(reply: Reply, session = true) {
  const calls: unknown[][] = [];
  const c = {
    select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
    eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
    update: (...a: unknown[]) => (calls.push(["update", ...a]), c),
    maybeSingle: () => (calls.push(["maybeSingle"]), c),
    then: (ok: (r: Reply) => unknown) => Promise.resolve(reply).then(ok),
  };
  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: session ? { user: { id: "u1" } } : null },
        error: null,
      })),
    },
    from: vi.fn((table: string) => (calls.push(["from", table]), c)),
  };
  return { client: client as unknown as SupabaseClient, calls };
}

afterEach(() => vi.unstubAllEnvs());

describe("FR-TLR-9 transcriptStore.load", () => {
  test("FR-TLR-9 reads only the flag from the student's own profile", async () => {
    const f = fakeClient({ data: { transcript_added: true }, error: null });
    expect(await transcriptStore(f.client).load()).toEqual({
      kind: "ok",
      added: true,
    });
    expect(f.calls).toEqual([
      ["from", "profiles"],
      ["select", "transcript_added"],
      ["eq", "user_id", "u1"],
      ["maybeSingle"],
    ]);
  });

  test.each([
    [{ data: null, error: null }],
    [{ data: { transcript_added: null }, error: null }],
  ])("FR-TLR-9 no saved flag is off", async (reply) => {
    expect(await transcriptStore(fakeClient(reply).client).load()).toEqual({
      kind: "ok",
      added: false,
    });
  });

  test("FR-TLR-9 a failed read is an error", async () => {
    const f = fakeClient({ data: null, error: { message: "x" } });
    expect(await transcriptStore(f.client).load()).toEqual({ kind: "error" });
  });

  test("FR-TLR-9 signed out reads nothing", async () => {
    const f = fakeClient({ data: null, error: null }, false);
    expect(await transcriptStore(f.client).load()).toEqual({
      kind: "signed-out",
    });
    expect(f.calls).toEqual([]);
  });
});

describe("FR-TLR-9 transcriptStore.save", () => {
  test("FR-TLR-9 updates only the flag on the student's own row", async () => {
    const f = fakeClient({ data: [{ user_id: "u1" }], error: null });
    expect(await transcriptStore(f.client).save(true)).toBe("ok");
    expect(f.calls).toEqual([
      ["from", "profiles"],
      ["update", { transcript_added: true }],
      ["eq", "user_id", "u1"],
      ["select", "user_id"],
    ]);
  });

  test("FR-TLR-9 a write error is an error", async () => {
    const reply = { data: null, error: { message: "x" } };
    expect(await transcriptStore(fakeClient(reply).client).save(false)).toBe(
      "error",
    );
  });

  test("FR-TLR-9 no profile row to change says so, not a connection error", async () => {
    const reply = { data: [], error: null };
    expect(await transcriptStore(fakeClient(reply).client).save(true)).toBe(
      "no-profile",
    );
  });

  test("FR-TLR-9 signed out saves nothing", async () => {
    const f = fakeClient({ data: null, error: null }, false);
    expect(await transcriptStore(f.client).save(true)).toBe("signed-out");
    expect(f.calls).toEqual([]);
  });
});

describe("FR-TLR-9 browserTranscriptStore", () => {
  test("FR-TLR-9 null when Supabase isn't configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserTranscriptStore()).toBeNull();
  });

  test("FR-TLR-9 a store when it is", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    expect(Object.keys(browserTranscriptStore() ?? {}).sort()).toEqual([
      "load",
      "save",
    ]);
  });
});
