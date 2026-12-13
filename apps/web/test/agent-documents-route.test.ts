// FR-TLR-6 / FR-APR-4 POST /api/agent/v1/documents (issue #48, D5).
// Seam: agentData.registerDocument(user_id, body) -> { document_id } | "not_found".
import { DocumentRegisterResponse } from "@nuworks/contract";
import { beforeEach, expect, test, vi } from "vitest";
import {
  auth,
  fakeWithDevice,
  USER_A,
  USER_B,
} from "./helpers/fake-agent-route";

vi.mock("../src/lib/agent-route", () => ({ withDevice: fakeWithDevice }));
const registerDocument = vi.fn();
vi.mock("../src/lib/agent-data", () => ({
  agentData: { registerDocument: (...a: unknown[]) => registerDocument(...a) },
}));

import { POST } from "../src/app/api/agent/v1/documents/route";

const APP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DOC_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const valid = {
  application_id: APP,
  doc_type: "resume",
  content_json: { headline: "Backend intern" },
  pdf_path: `${USER_A}/${APP}/resume.pdf`,
  version: 3,
  profile_version: 1,
};
const post = (body: unknown, token: string | null = "token-a") =>
  POST(
    new Request("http://localhost/api/agent/v1/documents", {
      method: "POST",
      headers: { "content-type": "application/json", ...auth(token) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    undefined,
  );
const nest = (depth: number): unknown => {
  let v: unknown = "x";
  for (let i = 0; i < depth; i++) v = { a: v };
  return v;
};

beforeEach(() => {
  registerDocument.mockReset();
  registerDocument.mockResolvedValue({ document_id: DOC_ID });
});

test("FR-TLR-6 a valid registration returns DocumentRegisterResponse", async () => {
  const res = await post(valid);
  expect(res.status).toBe(200);
  const json = await res.json();
  expect(DocumentRegisterResponse.parse(json)).toEqual({ document_id: DOC_ID });
});

test("FR-TLR-6 the data layer gets the token's user_id and the parsed body", async () => {
  await post(valid);
  expect(registerDocument).toHaveBeenCalledWith(USER_A, valid);
});

test("FR-TLR-6 no token returns 401 and writes nothing", async () => {
  expect((await post(valid, null)).status).toBe(401);
  expect((await post(valid, "revoked-token")).status).toBe(401);
  expect(registerDocument).not.toHaveBeenCalled();
});

test("FR-TLR-6 a user_id key is rejected (strict schema)", async () => {
  const res = await post({ ...valid, user_id: USER_B });
  expect(res.status).toBe(400);
  expect(registerDocument).not.toHaveBeenCalled();
});

test("FR-TLR-6 an unknown key is rejected", async () => {
  expect((await post({ ...valid, extra: 1 })).status).toBe(400);
});

test("FR-TLR-6 doc_type transcript is rejected", async () => {
  const res = await post({
    ...valid,
    doc_type: "transcript",
    pdf_path: `${USER_A}/${APP}/transcript.pdf`,
  });
  expect(res.status).toBe(400);
  expect(registerDocument).not.toHaveBeenCalled();
});

test("FR-TLR-6 pdf_path that disagrees with doc_type or application is 400 with field errors", async () => {
  const wrongType = await post({
    ...valid,
    pdf_path: `${USER_A}/${APP}/cover_letter.pdf`,
  });
  expect(wrongType.status).toBe(400);
  expect(Object.keys((await wrongType.json()).field_errors)).toContain(
    "pdf_path",
  );
  const other = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  expect(
    (await post({ ...valid, pdf_path: `${USER_A}/${other}/resume.pdf` }))
      .status,
  ).toBe(400);
  expect(registerDocument).not.toHaveBeenCalled();
});

test("FR-TLR-6 a bad body returns 400 with field errors", async () => {
  const res = await post({ ...valid, version: 0 });
  expect(res.status).toBe(400);
  expect(Object.keys((await res.json()).field_errors)).toContain("version");
});

test("FR-TLR-6 a body that is not JSON returns 400", async () => {
  expect((await post("{oops")).status).toBe(400);
});

test("FR-TLR-6 content_json over 100000 bytes is 400", async () => {
  const res = await post({
    ...valid,
    content_json: { blob: "a".repeat(100_001) },
  });
  expect(res.status).toBe(400);
  expect(registerDocument).not.toHaveBeenCalled();
});

test("FR-TLR-6 content_json containing NUL is 400", async () => {
  const res = await post({
    ...valid,
    content_json: { headline: "bad\u0000byte" },
  });
  expect(res.status).toBe(400);
  expect(registerDocument).not.toHaveBeenCalled();
});

test("FR-TLR-6 content_json nested deeper than 64 levels is 400, not a crash", async () => {
  const res = await post({ ...valid, content_json: nest(65) });
  expect(res.status).toBe(400);
  expect(registerDocument).not.toHaveBeenCalled();
});

test("FR-TLR-6 pdf_path under another student's prefix is refused (A01)", async () => {
  const res = await post({ ...valid, pdf_path: `${USER_B}/${APP}/resume.pdf` });
  expect([400, 403]).toContain(res.status);
  expect(registerDocument).not.toHaveBeenCalled();
});

test("FR-TLR-6 another student's application returns 404 without leaking", async () => {
  registerDocument.mockResolvedValue("not_found");
  const res = await post(valid);
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: "not_found" });
});

test("FR-TLR-6 a data-layer failure is a generic 500 with no content echoed", async () => {
  registerDocument.mockRejectedValue(new Error("boom headline Backend intern"));
  const res = await post(valid);
  expect(res.status).toBe(500);
  expect(JSON.stringify(await res.json())).not.toContain("Backend intern");
});

test("FR-TLR-6 a document for an application that is not in tailoring returns 409", async () => {
  registerDocument.mockResolvedValue("conflict");
  const res = await post(valid);
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({ error: "conflict" });
});
