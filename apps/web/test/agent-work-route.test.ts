// FR-APR-4 / FR-APR-3 GET /api/agent/v1/work (issue #48, D5).
// Seam: src/lib/agent-data.ts exports `agentData.listWork(user_id, since | null)`; the route
// maps the token's user_id into it (never from the request) and shapes the response.
import { WorkResponse } from "@nuworks/contract";
import { beforeEach, expect, test, vi } from "vitest";
import {
  auth,
  fakeWithDevice,
  USER_A,
  USER_B,
} from "./helpers/fake-agent-route";

vi.mock("../src/lib/agent-route", () => ({ withDevice: fakeWithDevice }));
const listWork = vi.fn();
vi.mock("../src/lib/agent-data", () => ({
  agentData: { listWork: (...a: unknown[]) => listWork(...a) },
}));
const loginRequested = vi.fn();
vi.mock("../src/lib/agent-store", () => ({
  agentStore: { loginRequested: (...a: unknown[]) => loginRequested(...a) },
}));

import { GET } from "../src/app/api/agent/v1/work/route";

const APP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const APP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const JOB = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const doc = (doc_type: string, extra = {}) => ({
  id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  doc_type,
  version: 2,
  pending_request: "none",
  redo_note: null,
  content_json: { headline: "x" },
  ...extra,
});
const row = (id: string, extra = {}) => ({
  id,
  job_id: JOB,
  nuworks_job_id: "0123456789abcdef0123456789abcdef",
  status: "tailoring",
  updated_at: "2026-12-10T10:00:00.000Z",
  documents: [doc("resume")],
  ...extra,
});
const get = (qs = "", token: string | null = "token-a") =>
  GET(
    new Request(`http://localhost/api/agent/v1/work${qs}`, {
      headers: auth(token),
    }),
    undefined,
  );

beforeEach(() => {
  listWork.mockReset();
  loginRequested.mockReset();
  loginRequested.mockResolvedValue(false);
  listWork.mockImplementation(async (uid: string) =>
    uid === USER_A ? [row(APP_A)] : [row(APP_B)],
  );
});

test("FR-APR-4 no token returns 401 and never reads data", async () => {
  expect((await get("", null)).status).toBe(401);
  expect(listWork).not.toHaveBeenCalled();
});

test("FR-APR-4 a revoked or unknown token returns 401", async () => {
  expect((await get("", "revoked-token")).status).toBe(401);
  expect(listWork).not.toHaveBeenCalled();
});

test("FR-APR-4 reads only the token owner's applications", async () => {
  const a = await (await get()).json();
  expect(listWork).toHaveBeenLastCalledWith(USER_A, null);
  expect(a.applications.map((x: { id: string }) => x.id)).toEqual([APP_A]);
  const b = await (await get("", "token-b")).json();
  expect(listWork).toHaveBeenLastCalledWith(USER_B, null);
  expect(b.applications.map((x: { id: string }) => x.id)).toEqual([APP_B]);
});

test("FR-APR-4 a user_id query param cannot pick another student", async () => {
  await get(`?user_id=${USER_B}`);
  expect(listWork).toHaveBeenLastCalledWith(USER_A, null);
});

test("FR-APR-4 response passes WorkResponse.parse", async () => {
  const res = await get();
  expect(res.status).toBe(200);
  expect(WorkResponse.safeParse(await res.json()).success).toBe(true);
});

test("FR-APR-3 approved_versions is always present: null until Approve", async () => {
  const [app] = (await (await get()).json()).applications;
  expect(Object.hasOwn(app, "approved_versions")).toBe(true);
  expect(app.approved_versions).toBeNull();
});

test("FR-APR-3 approved_versions passes through for an approved application", async () => {
  listWork.mockResolvedValue([
    row(APP_A, {
      status: "approved",
      approved_versions: { resume: 2, cover_letter: 1 },
    }),
  ]);
  const [app] = (await (await get()).json()).applications;
  expect(app.status).toBe("approved");
  expect(app.approved_versions).toEqual({ resume: 2, cover_letter: 1 });
});

test("FR-APR-3 transcript never appears in documents or approved_versions", async () => {
  listWork.mockResolvedValue([
    row(APP_A, {
      status: "approved",
      approved_versions: { resume: 2, transcript: 1 },
      documents: [doc("resume"), doc("transcript")],
    }),
  ]);
  const [app] = (await (await get()).json()).applications;
  expect(app.documents.map((d: { doc_type: string }) => d.doc_type)).toEqual([
    "resume",
  ]);
  expect(app.approved_versions).toEqual({ resume: 2 });
});

test("FR-APR-4 documents carry pending_request and redo_note", async () => {
  listWork.mockResolvedValue([
    row(APP_A, {
      documents: [
        doc("resume", { pending_request: "redo", redo_note: "shorter" }),
      ],
    }),
  ]);
  const [app] = (await (await get()).json()).applications;
  expect(app.documents[0]).toMatchObject({
    pending_request: "redo",
    redo_note: "shorter",
    version: 2,
  });
});

test("FR-APR-4 since narrows by updated_at: passed to the data layer as an ISO instant", async () => {
  expect((await get("?since=2026-12-10T09:00:00.000Z")).status).toBe(200);
  expect(listWork).toHaveBeenLastCalledWith(USER_A, "2026-12-10T09:00:00.000Z");
});

test("FR-APR-4 invalid since returns 400 with field errors", async () => {
  const res = await get("?since=yesterday");
  expect(res.status).toBe(400);
  expect(Object.keys((await res.json()).field_errors)).toContain("since");
  expect(listWork).not.toHaveBeenCalled();
});

test("FR-APR-4 an empty queue returns an empty list", async () => {
  listWork.mockResolvedValue([]);
  expect(await (await get()).json()).toEqual({
    applications: [],
    login_requested: false,
  });
});

test("FR-APR-4 logs never carry resume content or ids", async () => {
  const spies = (["log", "info", "warn", "error"] as const).map((m) =>
    vi.spyOn(console, m),
  );
  await get();
  for (const s of spies)
    expect(JSON.stringify(s.mock.calls)).not.toContain("headline");
  vi.restoreAllMocks();
});

test("FR-AGT-2 login_requested mirrors the token owner's request flag", async () => {
  loginRequested.mockImplementation(async (uid: string) => uid === USER_A);
  const a = await (await get()).json();
  expect(a.login_requested).toBe(true);
  expect(loginRequested).toHaveBeenLastCalledWith(USER_A);
  const b = await (await get("", "token-b")).json();
  expect(b.login_requested).toBe(false);
  expect(loginRequested).toHaveBeenLastCalledWith(USER_B);
});

test("FR-AGT-2 login_requested is false when no request is stored, and still parses as WorkResponse", async () => {
  const body = await (await get()).json();
  expect(body.login_requested).toBe(false);
  expect(WorkResponse.safeParse(body).success).toBe(true);
});

test("FR-AGT-2 a user_id query param cannot read another student's request flag", async () => {
  await get(`?user_id=${USER_B}`);
  expect(loginRequested).toHaveBeenLastCalledWith(USER_A);
});

test("FR-AGT-2 a store failure is a generic 500 with no detail (A09)", async () => {
  loginRequested.mockRejectedValue(new Error("secret student@x.edu detail"));
  const res = await get();
  expect(res.status).toBe(500);
  expect(JSON.stringify(await res.json())).not.toContain("secret");
});
