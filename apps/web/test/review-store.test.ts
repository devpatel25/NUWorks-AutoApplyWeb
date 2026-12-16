// FR-APR-3 the review screen through Supabase, with a fake client standing in
// for supabase-js.
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  browserReviewStore,
  reviewStore,
} from "../src/lib/supabase/review-store";
import { APP_ID, doc, reviewApp, reviewJob } from "./review-fixtures";

type Reply = { data: unknown; error: unknown };

function fakeClient(
  replies: Reply[],
  opts: { session?: boolean; signed?: Reply } = {},
) {
  const calls: unknown[][] = [];
  const queue = [...replies];
  const chain = () => {
    const reply = queue.shift() ?? { data: null, error: { code: "none" } };
    const c = {
      select: (...a: unknown[]) => (calls.push(["select", ...a]), c),
      update: (...a: unknown[]) => (calls.push(["update", ...a]), c),
      eq: (...a: unknown[]) => (calls.push(["eq", ...a]), c),
      maybeSingle: () => (calls.push(["maybeSingle"]), c),
      then: (ok: (r: Reply) => unknown) => Promise.resolve(reply).then(ok),
    };
    return c;
  };
  const createSignedUrls = vi.fn(
    async (paths: string[], expiresIn: number) => (
      calls.push(["createSignedUrls", paths, expiresIn]),
      opts.signed ?? {
        data: paths.map((path) => ({
          path,
          signedUrl: `https://signed/${path}`,
          error: null,
        })),
        error: null,
      }
    ),
  );
  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: {
          session: (opts.session ?? true) ? { user: { id: "u1" } } : null,
        },
        error: null,
      })),
    },
    from: vi.fn((table: string) => (calls.push(["from", table]), chain())),
    storage: {
      from: vi.fn(
        (bucket: string) => (
          calls.push(["bucket", bucket]),
          { createSignedUrls }
        ),
      ),
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const DOCS = [
  doc("d1", "resume", { version: 3 }),
  doc("d2", "cover_letter", { pdf_path: null }),
];

describe("FR-APR-3 reviewStore.load", () => {
  test("FR-APR-3 no session means signed out, and nothing is read", async () => {
    const f = fakeClient([], { session: false });
    expect(await reviewStore(f.client).load(APP_ID)).toEqual({
      kind: "signed-out",
    });
    expect(f.calls).toEqual([]);
  });

  test("FR-APR-3 reads the application, its job, its documents and signed PDF links", async () => {
    const f = fakeClient([
      { data: reviewApp(), error: null },
      { data: reviewJob(), error: null },
      { data: DOCS, error: null },
    ]);
    expect(await reviewStore(f.client).load(APP_ID)).toEqual({
      kind: "ok",
      application: reviewApp(),
      job: reviewJob(),
      documents: DOCS,
      pdfUrls: { d1: `https://signed/u1/${APP_ID}/resume.pdf` },
      transcriptAdded: false,
    });
    expect(f.calls).toEqual([
      ["from", "applications"],
      ["select", "id, job_id, status, approved_at"],
      ["eq", "id", APP_ID],
      ["maybeSingle"],
      ["from", "jobs"],
      [
        "select",
        "id, title, employer, location, deadline, description, manual_reason, required_docs",
      ],
      ["eq", "id", "j1"],
      ["maybeSingle"],
      ["from", "tailored_documents"],
      [
        "select",
        "id, doc_type, version, pdf_path, pending_request, content_json",
      ],
      ["eq", "application_id", APP_ID],
      ["bucket", "resumes"],
      ["createSignedUrls", [`u1/${APP_ID}/resume.pdf`], 600],
    ]);
  });

  test("FR-APR-3 no PDFs means no signing call", async () => {
    const f = fakeClient([
      { data: reviewApp(), error: null },
      { data: reviewJob(), error: null },
      { data: [], error: null },
    ]);
    const loaded = await reviewStore(f.client).load(APP_ID);
    expect(loaded).toMatchObject({ kind: "ok", pdfUrls: {} });
    expect(f.calls.some((c) => c[0] === "createSignedUrls")).toBe(false);
  });

  test("FR-APR-3 a signing failure still loads, just without links", async () => {
    const f = fakeClient(
      [
        { data: reviewApp(), error: null },
        { data: reviewJob(), error: null },
        { data: DOCS, error: null },
      ],
      { signed: { data: null, error: { message: "x" } } },
    );
    expect(await reviewStore(f.client).load(APP_ID)).toMatchObject({
      kind: "ok",
      pdfUrls: {},
    });
  });

  test("FR-APR-3 a missing application or job is not found", async () => {
    const none = fakeClient([{ data: null, error: null }]);
    expect(await reviewStore(none.client).load(APP_ID)).toEqual({
      kind: "not-found",
    });
    const noJob = fakeClient([
      { data: reviewApp(), error: null },
      { data: null, error: null },
    ]);
    expect(await reviewStore(noJob.client).load(APP_ID)).toEqual({
      kind: "not-found",
    });
  });

  test.each([
    [[{ data: null, error: { code: "500" } }]],
    [[{ data: { id: "x" }, error: null }]],
    [
      [
        { data: reviewApp(), error: null },
        { data: null, error: { code: "500" } },
      ],
    ],
    [
      [
        { data: reviewApp(), error: null },
        { data: reviewJob(), error: null },
        { data: null, error: { code: "500" } },
      ],
    ],
  ])("FR-APR-3 a read error is reported", async (replies) => {
    const f = fakeClient(replies);
    expect(await reviewStore(f.client).load(APP_ID)).toEqual({
      kind: "error",
    });
  });
});

describe("FR-APR-3 reviewStore.approve", () => {
  const CURRENT = [
    { doc_type: "resume", version: 3, pending_request: "none" },
    { doc_type: "cover_letter", version: 1, pending_request: "none" },
  ];
  const SHOWN = { resume: 3, cover_letter: 1 };

  test("FR-APR-3 rechecks the documents, then approves only from pending_approval", async () => {
    const f = fakeClient([
      { data: CURRENT, error: null },
      { data: [{ id: APP_ID }], error: null },
    ]);
    expect(await reviewStore(f.client).approve(APP_ID, SHOWN)).toBe("ok");
    expect(f.calls).toEqual([
      ["from", "tailored_documents"],
      ["select", "doc_type, version, pending_request"],
      ["eq", "application_id", APP_ID],
      ["from", "applications"],
      ["update", { status: "approved" }],
      ["eq", "id", APP_ID],
      ["eq", "status", "pending_approval"],
      ["select", "id"],
    ]);
  });

  test("FR-TLR-9 a posting that needs the transcript rechecks the flag before approving", async () => {
    const f = fakeClient([
      { data: CURRENT, error: null },
      { data: { transcript_added: true }, error: null },
      { data: [{ id: APP_ID }], error: null },
    ]);
    expect(await reviewStore(f.client).approve(APP_ID, SHOWN, true)).toBe("ok");
    expect(f.calls.slice(3, 7)).toEqual([
      ["from", "profiles"],
      ["select", "transcript_added"],
      ["eq", "user_id", "u1"],
      ["maybeSingle"],
    ]);
  });

  test("FR-TLR-9 a transcript switched off since the page loaded is refused, not approved", async () => {
    const f = fakeClient([
      { data: CURRENT, error: null },
      { data: { transcript_added: false }, error: null },
    ]);
    expect(await reviewStore(f.client).approve(APP_ID, SHOWN, true)).toBe(
      "refused",
    );
    expect(f.calls.some((c) => c[0] === "update")).toBe(false);
  });

  test("FR-APR-3 changed documents are not approved", async () => {
    const f = fakeClient([{ data: CURRENT, error: null }]);
    expect(
      await reviewStore(f.client).approve(APP_ID, {
        resume: 2,
        cover_letter: 1,
      }),
    ).toBe("changed");
    expect(f.calls.some((c) => c[0] === "update")).toBe(false);
  });

  test.each([
    [{ data: null, error: { code: "23514" } }, "refused"],
    [{ data: [], error: null }, "refused"],
    [{ data: null, error: { code: "500" } }, "error"],
  ] as const)("FR-APR-3 the save result %#", async (reply, result) => {
    const f = fakeClient([{ data: CURRENT, error: null }, reply]);
    expect(await reviewStore(f.client).approve(APP_ID, SHOWN)).toBe(result);
  });

  test("FR-APR-3 a failed recheck or no session is an error", async () => {
    const f = fakeClient([{ data: null, error: { code: "500" } }]);
    expect(await reviewStore(f.client).approve(APP_ID, SHOWN)).toBe("error");
    const out = fakeClient([], { session: false });
    expect(await reviewStore(out.client).approve(APP_ID, SHOWN)).toBe("error");
    expect(out.calls).toEqual([]);
  });
});

describe("FR-APR-3 reviewStore.skip", () => {
  test("FR-APR-3 skips only from pending_approval", async () => {
    const f = fakeClient([{ data: [{ id: APP_ID }], error: null }]);
    expect(await reviewStore(f.client).skip(APP_ID)).toBe("ok");
    expect(f.calls).toEqual([
      ["from", "applications"],
      ["update", { status: "skipped" }],
      ["eq", "id", APP_ID],
      ["eq", "status", "pending_approval"],
      ["select", "id"],
    ]);
  });

  test("FR-APR-3 no session is an error", async () => {
    const f = fakeClient([], { session: false });
    expect(await reviewStore(f.client).skip(APP_ID)).toBe("error");
  });
});

describe("FR-APR-3 browserReviewStore", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("FR-APR-3 null when Supabase isn't configured", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "");
    expect(browserReviewStore()).toBeNull();
  });
});

describe("FR-TLR-7 reviewStore.requestRedo and requestEdit", () => {
  const CONTENT = { summary: "New text." };
  const ORIGINAL = { summary: "Old text." };

  test("FR-TLR-7 Redo marks the document with the note, then sends the application back to tailoring", async () => {
    const f = fakeClient([
      { data: [{ id: "d1" }], error: null },
      { data: [{ id: APP_ID }], error: null },
    ]);
    expect(
      await reviewStore(f.client).requestRedo(APP_ID, "d1", 3, "More robotics"),
    ).toBe("ok");
    expect(f.calls).toEqual([
      ["from", "tailored_documents"],
      ["update", { pending_request: "redo", redo_note: "More robotics" }],
      ["eq", "id", "d1"],
      ["eq", "application_id", APP_ID],
      ["eq", "pending_request", "none"],
      ["eq", "version", 3],
      ["select", "id"],
      ["from", "applications"],
      ["update", { status: "tailoring" }],
      ["eq", "id", APP_ID],
      ["eq", "status", "pending_approval"],
      ["select", "id"],
    ]);
  });

  test("FR-TLR-7 Edit sends the edited content and clears any old note", async () => {
    const f = fakeClient([
      { data: [{ id: "d1" }], error: null },
      { data: [{ id: APP_ID }], error: null },
    ]);
    expect(
      await reviewStore(f.client).requestEdit(
        APP_ID,
        "d1",
        3,
        CONTENT,
        ORIGINAL,
      ),
    ).toBe("ok");
    expect(f.calls.slice(0, 2)).toEqual([
      ["from", "tailored_documents"],
      [
        "update",
        { pending_request: "edit", content_json: CONTENT, redo_note: null },
      ],
    ]);
  });

  test("FR-TLR-7 a stale page can't change a newer version: it only matches the version on screen", async () => {
    const f = fakeClient([{ data: [], error: null }]);
    expect(
      await reviewStore(f.client).requestEdit(
        APP_ID,
        "d1",
        2,
        CONTENT,
        ORIGINAL,
      ),
    ).toBe("refused");
    expect(f.calls).toContainEqual(["eq", "version", 2]);
    expect(f.calls.filter((c) => c[0] === "from")).toEqual([
      ["from", "tailored_documents"],
    ]);
  });

  test("FR-TLR-7 a document that already has a request (or moved on) is refused, and the application isn't touched", async () => {
    const f = fakeClient([{ data: [], error: null }]);
    expect(
      await reviewStore(f.client).requestRedo(APP_ID, "d1", 3, "More robotics"),
    ).toBe("refused");
    expect(f.calls.filter((c) => c[0] === "from")).toEqual([
      ["from", "tailored_documents"],
    ]);
  });

  test("FR-TLR-7 if the application can't move, the document is put back as it was", async () => {
    const f = fakeClient([
      { data: [{ id: "d1" }], error: null },
      { data: [], error: null },
      { data: [{ id: "d1" }], error: null },
    ]);
    expect(
      await reviewStore(f.client).requestEdit(
        APP_ID,
        "d1",
        3,
        CONTENT,
        ORIGINAL,
      ),
    ).toBe("refused");
    expect(f.calls.slice(-6)).toEqual([
      ["from", "tailored_documents"],
      [
        "update",
        { pending_request: "none", content_json: ORIGINAL, redo_note: null },
      ],
      ["eq", "id", "d1"],
      ["eq", "pending_request", "edit"],
      ["eq", "version", 3],
      ["select", "id"],
    ]);
  });

  test("FR-TLR-7 a Redo that can't move the application clears its note again", async () => {
    const f = fakeClient([
      { data: [{ id: "d1" }], error: null },
      { data: null, error: { code: "500" } },
      { data: [{ id: "d1" }], error: null },
    ]);
    expect(
      await reviewStore(f.client).requestRedo(APP_ID, "d1", 3, "More robotics"),
    ).toBe("error");
    expect(f.calls.slice(-6, -4)).toEqual([
      ["from", "tailored_documents"],
      ["update", { pending_request: "none", redo_note: null }],
    ]);
  });

  test("FR-TLR-7 a write error on the document is an error", async () => {
    const f = fakeClient([{ data: null, error: { code: "42501" } }]);
    expect(
      await reviewStore(f.client).requestRedo(APP_ID, "d1", 3, "More robotics"),
    ).toBe("error");
  });

  test("FR-TLR-7 signed out sends nothing", async () => {
    const f = fakeClient([], { session: false });
    expect(
      await reviewStore(f.client).requestRedo(APP_ID, "d1", 3, "More robotics"),
    ).toBe("error");
    expect(f.calls).toEqual([]);
  });
});

describe("FR-TLR-7 reviewStore.resend", () => {
  test("FR-TLR-7 sends a stuck application back to tailoring, only from pending_approval", async () => {
    const f = fakeClient([
      {
        data: [{ pending_request: "none" }, { pending_request: "redo" }],
        error: null,
      },
      { data: [{ id: APP_ID }], error: null },
    ]);
    expect(await reviewStore(f.client).resend(APP_ID)).toBe("ok");
    expect(f.calls).toEqual([
      ["from", "tailored_documents"],
      ["select", "pending_request"],
      ["eq", "application_id", APP_ID],
      ["from", "applications"],
      ["update", { status: "tailoring" }],
      ["eq", "id", APP_ID],
      ["eq", "status", "pending_approval"],
      ["select", "id"],
    ]);
  });

  test("FR-TLR-7 an application that moved on is refused", async () => {
    const f = fakeClient([
      { data: [{ pending_request: "edit" }], error: null },
      { data: [], error: null },
    ]);
    expect(await reviewStore(f.client).resend(APP_ID)).toBe("refused");
  });

  test("FR-TLR-7 with no request still waiting (a stale page) nothing is sent", async () => {
    const f = fakeClient([
      { data: [{ pending_request: "none" }], error: null },
    ]);
    expect(await reviewStore(f.client).resend(APP_ID)).toBe("refused");
    expect(f.calls.filter((c) => c[0] === "from")).toEqual([
      ["from", "tailored_documents"],
    ]);
  });

  test("FR-TLR-7 a failed read of the documents is an error", async () => {
    const f = fakeClient([{ data: null, error: { code: "500" } }]);
    expect(await reviewStore(f.client).resend(APP_ID)).toBe("error");
  });

  test("FR-TLR-7 signed out sends nothing", async () => {
    const f = fakeClient([], { session: false });
    expect(await reviewStore(f.client).resend(APP_ID)).toBe("error");
    expect(f.calls).toEqual([]);
  });
});

describe("FR-TLR-5 reviewStore.loadProfile", () => {
  test("FR-TLR-5 reads the student's own profile_json", async () => {
    const f = fakeClient([
      { data: { profile_json: { skills: ["Python"] } }, error: null },
    ]);
    expect(await reviewStore(f.client).loadProfile()).toEqual({
      skills: ["Python"],
    });
    expect(f.calls).toEqual([
      ["from", "profiles"],
      ["select", "profile_json"],
      ["eq", "user_id", "u1"],
      ["maybeSingle"],
    ]);
  });

  test("FR-TLR-5 an error or no session gives null", async () => {
    expect(
      await reviewStore(
        fakeClient([{ data: null, error: { code: "500" } }]).client,
      ).loadProfile(),
    ).toBeNull();
    expect(
      await reviewStore(
        fakeClient([], { session: false }).client,
      ).loadProfile(),
    ).toBeNull();
  });
});

describe("FR-TLR-9 reviewStore.load and the transcript", () => {
  const job = reviewJob({ required_docs: ["resume", "transcript"] });

  test("FR-TLR-9 a posting that asks for it reads the student's transcript flag", async () => {
    const f = fakeClient([
      { data: reviewApp(), error: null },
      { data: job, error: null },
      { data: [], error: null },
      { data: { transcript_added: true }, error: null },
    ]);
    expect(await reviewStore(f.client).load(APP_ID)).toMatchObject({
      kind: "ok",
      transcriptAdded: true,
    });
    expect(f.calls.slice(-4)).toEqual([
      ["from", "profiles"],
      ["select", "transcript_added"],
      ["eq", "user_id", "u1"],
      ["maybeSingle"],
    ]);
  });

  test("FR-TLR-9 no profile row means not added", async () => {
    const f = fakeClient([
      { data: reviewApp(), error: null },
      { data: job, error: null },
      { data: [], error: null },
      { data: null, error: null },
    ]);
    expect(await reviewStore(f.client).load(APP_ID)).toMatchObject({
      kind: "ok",
      transcriptAdded: false,
    });
  });

  test("FR-TLR-9 a failed read of the flag is an error, not a guess", async () => {
    const f = fakeClient([
      { data: reviewApp(), error: null },
      { data: job, error: null },
      { data: [], error: null },
      { data: null, error: { message: "x" } },
    ]);
    expect(await reviewStore(f.client).load(APP_ID)).toEqual({
      kind: "error",
    });
  });

  test("FR-TLR-9 a session that ends mid-load is an error, and the flag isn't read", async () => {
    const f = fakeClient([
      { data: reviewApp(), error: null },
      { data: job, error: null },
      { data: [], error: null },
      { data: { transcript_added: true }, error: null },
    ]);
    const signedIn = await f.client.auth.getSession();
    vi.mocked(f.client.auth.getSession)
      .mockResolvedValueOnce(signedIn)
      .mockResolvedValueOnce({ data: { session: null }, error: null });
    expect(await reviewStore(f.client).load(APP_ID)).toEqual({
      kind: "error",
    });
    expect(f.calls.some((c) => c[1] === "profiles")).toBe(false);
  });

  test("FR-TLR-9 a posting that doesn't ask for it doesn't read the flag", async () => {
    const f = fakeClient([
      { data: reviewApp(), error: null },
      { data: reviewJob(), error: null },
      { data: [], error: null },
    ]);
    await reviewStore(f.client).load(APP_ID);
    expect(f.calls.some((c) => c[1] === "profiles")).toBe(false);
  });
});
