// FR-AGT-5 POST /api/agent/v1/uploads (issue #116).
// Seam: agentData.recordUploads(user_id, body) -> "ok" | "not_found".
import { beforeEach, expect, test, vi } from "vitest";
import {
  auth,
  fakeWithDevice,
  USER_A,
  USER_B,
} from "./helpers/fake-agent-route";

vi.mock("../src/lib/agent-route", () => ({ withDevice: fakeWithDevice }));
const recordUploads = vi.fn();
vi.mock("../src/lib/agent-data", () => ({
  agentData: { recordUploads: (...a: unknown[]) => recordUploads(...a) },
}));

import { POST } from "../src/app/api/agent/v1/uploads/route";

const APP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const valid = {
  uploads: [
    { nuworks_document_id: "d1", application_id: APP, is_transcript: false },
  ],
  deleted_ids: ["d0"],
};
const post = (body: unknown, token: string | null = "token-a") =>
  POST(
    new Request("http://localhost/api/agent/v1/uploads", {
      method: "POST",
      headers: { "content-type": "application/json", ...auth(token) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    undefined,
  );

beforeEach(() => {
  recordUploads.mockReset();
  recordUploads.mockResolvedValue("ok");
});

test("FR-AGT-5 a valid record returns OkResponse and passes the token's user_id", async () => {
  const res = await post(valid);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
  expect(recordUploads).toHaveBeenCalledWith(USER_A, valid);
});

test("FR-AGT-5 no or revoked token is 401 and writes nothing", async () => {
  expect((await post(valid, null)).status).toBe(401);
  expect((await post(valid, "revoked-token")).status).toBe(401);
  expect(recordUploads).not.toHaveBeenCalled();
});

test("FR-AGT-5 a user_id or unknown key is rejected (strict schema)", async () => {
  expect((await post({ ...valid, user_id: USER_B })).status).toBe(400);
  expect((await post({ ...valid, extra: 1 })).status).toBe(400);
  expect(recordUploads).not.toHaveBeenCalled();
});

test("FR-AGT-5 a bad body is 400 with field errors", async () => {
  const res = await post({ ...valid, deleted_ids: "d0" });
  expect(res.status).toBe(400);
  expect(Object.keys((await res.json()).field_errors)).toContain("deleted_ids");
  expect((await post("{oops")).status).toBe(400);
});

test("FR-AGT-5 another student's application is 404", async () => {
  recordUploads.mockResolvedValue("not_found");
  const res = await post(valid);
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: "not_found" });
});

test("FR-AGT-5 a data-layer failure is a generic 500", async () => {
  recordUploads.mockRejectedValue(new Error("boom d1"));
  const res = await post(valid);
  expect(res.status).toBe(500);
  expect(JSON.stringify(await res.json())).not.toContain("d1");
});
