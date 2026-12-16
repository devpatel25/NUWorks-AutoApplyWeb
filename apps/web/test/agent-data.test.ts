// FR-TLR-6 / FR-APR-5 server-only data layer behind the D5 routes (service role, PostgREST).
// Shape-agnostic where it can be: stubs fetch, inspects method, URL and JSON body only.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { agentData } from "../src/lib/agent-data";

const USER = "11111111-1111-4111-8111-111111111111";
const APP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
type Call = { method: string; url: string; body: string };
let calls: Call[];
const stub = (handler: (c: Call) => Response) =>
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const c = {
      method: init.method ?? "GET",
      url: String(url),
      body: String(init.body ?? ""),
    };
    calls.push(c);
    return handler(c);
  });

beforeEach(() => {
  calls = [];
  vi.stubEnv("SUPABASE_URL", "http://supabase.test");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key-test");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const registerInput = {
  application_id: APP,
  doc_type: "resume" as const,
  content_json: { headline: "x" },
  pdf_path: `${USER}/${APP}/resume.pdf`,
  version: 4,
  profile_version: 2,
};

test("FR-TLR-6 registering a document clears pending_request and redo_note", async () => {
  stub((c) =>
    c.method === "GET"
      ? Response.json([{ id: APP, status: "tailoring" }])
      : Response.json([
          { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", application_id: APP },
        ]),
  );
  await agentData.registerDocument(USER, registerInput);
  const writes = calls
    .filter((c) => c.method !== "GET")
    .map((c) => c.body)
    .join("\n");
  expect(writes).toContain('"pending_request":"none"');
  expect(writes).toContain('"redo_note":null');
  expect(writes).toContain('"version":4');
  expect(writes).toContain(`${USER}/${APP}/resume.pdf`);
});

test("FR-TLR-6 an application that is not the student's returns not_found and writes nothing", async () => {
  stub(() => Response.json([]));
  expect(await agentData.registerDocument(USER, registerInput)).toBe(
    "not_found",
  );
  expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
});

test.each([
  "submitting",
  "submitted",
  "approved",
  "expired",
  "pending_approval",
])(
  "FR-TLR-6 registering a document while the application is %s returns conflict and writes nothing",
  async (status) => {
    stub(() => Response.json([{ id: APP, status }]));
    expect(await agentData.registerDocument(USER, registerInput)).toBe(
      "conflict",
    );
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
  },
);

test("FR-APR-5 status with no matching application returns not_found without calling the rpc", async () => {
  stub(() => Response.json([]));
  expect(
    await agentData.setApplicationStatus(USER, APP, "submitting", null),
  ).toBe("not_found");
  expect(calls.some((c) => c.url.includes("agent_set_status"))).toBe(false);
});

test("FR-APR-5 status calls agent_set_status with the student's user_id", async () => {
  stub((c) =>
    c.url.includes("agent_set_status")
      ? new Response(null, { status: 204 })
      : Response.json([{ id: APP, status: "approved" }]),
  );
  expect(
    await agentData.setApplicationStatus(USER, APP, "failed", "no room"),
  ).toBe("ok");
  const rpc = calls.find((c) => c.url.includes("agent_set_status"))!;
  expect(JSON.parse(rpc.body)).toMatchObject({
    p_user_id: USER,
    p_application_id: APP,
    p_to: "failed",
    p_reason: "no room",
  });
});

test("FR-APR-5 a 23514 from the status trigger maps to illegal", async () => {
  stub((c) =>
    c.url.includes("agent_set_status")
      ? Response.json(
          { code: "23514", message: "illegal transition x -> y" },
          { status: 400 },
        )
      : Response.json([{ id: APP, status: "approved" }]),
  );
  expect(
    await agentData.setApplicationStatus(USER, APP, "submitted", null),
  ).toBe("illegal");
});

test("FR-APR-4 listWork filters by user_id and tailoring|approved and never by since (updated_at is not bumped on status moves)", async () => {
  stub(() => Response.json([]));
  await agentData.listWork(USER, "2026-12-10T09:00:00.000Z");
  const url = decodeURIComponent(calls[0]!.url);
  expect(url).toContain(`user_id=eq.${USER}`);
  expect(url).toMatch(/tailoring/);
  expect(url).toMatch(/approved/);
  expect(url).not.toContain("2026-12-10T09:00:00.000Z");
  expect(url).not.toContain("updated_at=gt");
});

test("FR-APR-4 listWork without since adds no updated_at filter", async () => {
  stub(() => Response.json([]));
  await agentData.listWork(USER, null);
  expect(decodeURIComponent(calls[0]!.url)).not.toContain("updated_at=gt");
});

test("FR-APR-4 a failed query throws without echoing the URL or body", async () => {
  stub(() => new Response("secret body", { status: 500 }));
  const err = await agentData.listWork(USER, null).catch((e: Error) => e);
  expect(err).toBeInstanceOf(Error);
  expect((err as Error).message).not.toContain(USER);
  expect((err as Error).message).not.toContain("secret body");
});

const uploadsInput = {
  uploads: [
    { nuworks_document_id: "d1", application_id: APP, is_transcript: false },
    { nuworks_document_id: "d2", application_id: null, is_transcript: true },
  ],
  deleted_ids: ["d0"],
};
const appLookup = (c: Call) =>
  c.method === "GET" && c.url.includes("applications?");

test("FR-AGT-5 recordUploads inserts idempotently under the token's user_id", async () => {
  stub((c) =>
    appLookup(c)
      ? Response.json([{ status: "submitting" }])
      : Response.json([]),
  );
  expect(await agentData.recordUploads(USER, uploadsInput)).toBe("ok");
  const post = calls.find(
    (c) => c.method === "POST" && c.url.includes("agent_uploads"),
  );
  expect(post?.url).toContain("on_conflict=user_id,nuworks_document_id");
  const rows = JSON.parse(post?.body ?? "[]");
  expect(rows).toHaveLength(2);
  expect(rows.every((r: { user_id: string }) => r.user_id === USER)).toBe(true);
  expect(rows[0]).toMatchObject({
    nuworks_document_id: "d1",
    application_id: APP,
    is_transcript: false,
  });
});

test("FR-AGT-5 recordUploads refuses another student's application and writes nothing", async () => {
  stub((c) => (appLookup(c) ? Response.json([]) : Response.json([])));
  expect(await agentData.recordUploads(USER, uploadsInput)).toBe("not_found");
  expect(calls.some((c) => c.method !== "GET")).toBe(false);
});

test("FR-AGT-5 recordUploads soft-deletes only the caller's own live rows", async () => {
  stub((c) =>
    appLookup(c)
      ? Response.json([{ status: "submitting" }])
      : Response.json([]),
  );
  await agentData.recordUploads(USER, uploadsInput);
  const patch = calls.find((c) => c.method === "PATCH");
  expect(patch?.url).toContain("agent_uploads");
  expect(patch?.url).toContain(`user_id=eq.${USER}`);
  expect(patch?.url).toMatch(/nuworks_document_id=in\.\(.*d0.*\)/);
  expect(patch?.url).toContain("deleted_at=is.null");
  expect(Object.keys(JSON.parse(patch?.body ?? "{}"))).toEqual(["deleted_at"]);
});

test("FR-AGT-5 recordUploads with nothing to record makes no write", async () => {
  stub(() => Response.json([]));
  expect(
    await agentData.recordUploads(USER, { uploads: [], deleted_ids: [] }),
  ).toBe("ok");
  expect(calls).toHaveLength(0);
});
