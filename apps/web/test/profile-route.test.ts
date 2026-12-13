// FR-TLR-1 POST /api/profile: 400 with field errors on bad input.
import { expect, test } from "vitest";
import { POST } from "../src/app/api/profile/route";

const valid = {
  contact: { full_name: "Jordan Demo", email: "jordan.demo@example.com" },
  links: [],
  education: [],
  experience: [],
  skills: ["Python"],
};

const post = (body: string) =>
  POST(
    new Request("http://localhost/api/profile", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    }),
  );

test("FR-TLR-1 a valid profile returns 200 and says it is not stored yet", async () => {
  const res = await post(JSON.stringify(valid));
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true, persisted: false });
});

test("FR-TLR-1 a NUL character in a link returns 400", async () => {
  const res = await post(
    JSON.stringify({
      ...valid,
      links: [{ label: "Site", url: "https://a.example.com/\u0000" }],
    }),
  );
  expect(res.status).toBe(400);
  expect(Object.keys((await res.json()).field_errors)).toEqual(["links.0.url"]);
});

test("FR-TLR-1 a body that is not JSON returns 400", async () => {
  const res = await post("{oops");
  expect(res.status).toBe(400);
  expect(await res.json()).toEqual({ error: "invalid_json" });
});

test("FR-TLR-1 an invalid profile returns 400 with field errors", async () => {
  const res = await post(
    JSON.stringify({
      ...valid,
      contact: { full_name: " ", email: "nope" },
    }),
  );
  expect(res.status).toBe(400);
  const body = await res.json();
  expect(body.error).toBe("invalid_profile");
  expect(Object.keys(body.field_errors).sort()).toEqual([
    "contact.email",
    "contact.full_name",
  ]);
});

test("FR-TLR-1 unknown keys such as user_id return 400", async () => {
  const res = await post(JSON.stringify({ ...valid, user_id: "someone" }));
  expect(res.status).toBe(400);
});
