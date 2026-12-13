// FR-APR-5 / FR-APR-4 POST /api/agent/v1/applications/{id}/status (issue #48, D5).
// Seam: agentData.setApplicationStatus(user_id, id, status, failure_reason | null)
//   -> "ok" | "illegal" (DB trigger refused, 23514) | "not_found" (no such row for this student).
import { OkResponse } from "@nuworks/contract";
import { beforeEach, expect, test, vi } from "vitest";
import { auth, fakeWithDevice, USER_A } from "./helpers/fake-agent-route";

vi.mock("../src/lib/agent-route", () => ({ withDevice: fakeWithDevice }));
const setApplicationStatus = vi.fn();
vi.mock("../src/lib/agent-data", () => ({
  agentData: {
    setApplicationStatus: (...a: unknown[]) => setApplicationStatus(...a),
  },
}));

import { POST } from "../src/app/api/agent/v1/applications/[id]/status/route";

const APP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const post = (body: unknown, id = APP, token: string | null = "token-a") =>
  POST(
    new Request(`http://localhost/api/agent/v1/applications/${id}/status`, {
      method: "POST",
      headers: { "content-type": "application/json", ...auth(token) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

beforeEach(() => {
  setApplicationStatus.mockReset();
  setApplicationStatus.mockResolvedValue("ok");
});

test.each(["pending_approval", "submitting", "submitted"])(
  "FR-APR-5 reports %s with the token's user_id and returns OkResponse",
  async (status) => {
    const res = await post({ status });
    expect(res.status).toBe(200);
    expect(OkResponse.parse(await res.json())).toMatchObject({ ok: true });
    expect(setApplicationStatus).toHaveBeenCalledWith(
      USER_A,
      APP,
      status,
      null,
    );
  },
);

test("FR-APR-5 failed passes the reason through", async () => {
  expect(
    (await post({ status: "failed", failure_reason: "session expired" }))
      .status,
  ).toBe(200);
  expect(setApplicationStatus).toHaveBeenCalledWith(
    USER_A,
    APP,
    "failed",
    "session expired",
  );
});

test("FR-APR-5 an explicit null failure_reason is accepted for non-failed", async () => {
  expect(
    (await post({ status: "submitted", failure_reason: null })).status,
  ).toBe(200);
});

test("FR-APR-5 no token returns 401 and changes nothing", async () => {
  expect((await post({ status: "submitting" }, APP, null)).status).toBe(401);
  expect(
    (await post({ status: "submitting" }, APP, "revoked-token")).status,
  ).toBe(401);
  expect(setApplicationStatus).not.toHaveBeenCalled();
});

test("FR-APR-5 failed without a reason is 400 with field errors", async () => {
  const res = await post({ status: "failed" });
  expect(res.status).toBe(400);
  expect((await res.json()).field_errors).toBeTruthy();
  expect((await post({ status: "failed", failure_reason: "" })).status).toBe(
    400,
  );
  expect(setApplicationStatus).not.toHaveBeenCalled();
});

test.each([
  "approved",
  "tailoring",
  "new_match",
  "skipped",
  "expired",
  "bogus",
])("FR-APR-5 agent cannot report %s (400)", async (status) => {
  expect((await post({ status })).status).toBe(400);
  expect(setApplicationStatus).not.toHaveBeenCalled();
});

test("FR-APR-5 unknown keys and user_id are rejected", async () => {
  expect((await post({ status: "submitting", user_id: USER_A })).status).toBe(
    400,
  );
  expect((await post({ status: "submitting", extra: 1 })).status).toBe(400);
  expect(setApplicationStatus).not.toHaveBeenCalled();
});

test("FR-APR-5 an id that is not a uuid is 400 with a field error", async () => {
  const res = await post({ status: "submitting" }, "not-a-uuid");
  expect(res.status).toBe(400);
  expect(Object.keys((await res.json()).field_errors)).toContain("id");
  expect(setApplicationStatus).not.toHaveBeenCalled();
});

test("FR-APR-5 a body that is not JSON returns 400", async () => {
  expect((await post("{oops")).status).toBe(400);
});

test("FR-APR-5 an illegal transition (pending_approval -> submitted) returns 409", async () => {
  setApplicationStatus.mockResolvedValue("illegal");
  const res = await post({ status: "submitted" });
  expect(res.status).toBe(409);
  expect((await res.json()).error).toBeTruthy();
});

test("FR-APR-5 another student's or unknown application returns 404, no existence leak", async () => {
  setApplicationStatus.mockResolvedValue("not_found");
  const res = await post({ status: "submitting" });
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: "not_found" });
});

test("FR-APR-5 a data-layer failure is a generic 500 with the reason not echoed", async () => {
  setApplicationStatus.mockRejectedValue(new Error("secret reason text"));
  const res = await post({
    status: "failed",
    failure_reason: "secret reason text",
  });
  expect(res.status).toBe(500);
  expect(JSON.stringify(await res.json())).not.toContain("secret");
});
