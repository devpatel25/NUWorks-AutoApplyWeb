// FR-TLR-1 POST /api/profile: only a signed-in student can save, the body is
// checked with the shared Profile schema (400 with field errors), and the save
// runs as that student. No network: lookups and saves are fakes.
import { describe, expect, test, vi } from "vitest";
import { POST } from "../src/app/api/profile/route";
import { makeProfileRoute } from "../src/lib/profile-route";

const valid = {
  contact: { full_name: "Jordan Demo", email: "jordan.demo@example.com" },
  links: [],
  education: [],
  experience: [],
  skills: ["Python"],
};

function setup(opts: { version?: number | null; fail?: boolean } = {}) {
  const lookupUser = vi.fn(async (token: string) =>
    token === "good-token" ? "u-1" : null,
  );
  const saveProfile = vi.fn(async () => {
    if (opts.fail) throw new Error("db down");
    return opts.version === undefined ? 4 : opts.version;
  });
  const route = makeProfileRoute({ lookupUser, saveProfile });
  return { lookupUser, saveProfile, route };
}

const post = (
  route: (r: Request) => Promise<Response>,
  body: string,
  auth: string | null = "Bearer good-token",
) =>
  route(
    new Request("http://localhost/api/profile", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(auth === null ? {} : { authorization: auth }),
      },
      body,
    }),
  );

describe("FR-TLR-1 POST /api/profile", () => {
  test("FR-TLR-1 a valid profile is saved as the signed-in student", async () => {
    const { saveProfile, route } = setup();
    const res = await post(route, JSON.stringify(valid));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      persisted: true,
      profile_version: 4,
    });
    expect(saveProfile).toHaveBeenCalledExactlyOnceWith(
      "good-token",
      "u-1",
      expect.objectContaining({
        contact: expect.objectContaining({ full_name: "Jordan Demo" }),
        skills: ["Python"],
      }),
    );
  });

  test.each([[null], ["Bearer bad-token"], ["Basic good-token"]])(
    "FR-TLR-1 no valid session (%s) is 401 and saves nothing",
    async (auth) => {
      const { saveProfile, route } = setup();
      const res = await post(route, JSON.stringify(valid), auth);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "unauthorized" });
      expect(saveProfile).not.toHaveBeenCalled();
    },
  );

  test("FR-TLR-1 the real route refuses a request with no session", async () => {
    const res = await post(POST, JSON.stringify(valid), null);
    expect(res.status).toBe(401);
  });

  test("FR-TLR-1 a NUL character in a link returns 400", async () => {
    const { route } = setup();
    const res = await post(
      route,
      JSON.stringify({
        ...valid,
        links: [{ label: "Site", url: "https://a.example.com/\u0000" }],
      }),
    );
    expect(res.status).toBe(400);
    expect(Object.keys((await res.json()).field_errors)).toEqual([
      "links.0.url",
    ]);
  });

  test("FR-TLR-1 a body that is not JSON returns 400", async () => {
    const { route } = setup();
    const res = await post(route, "{oops");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_json" });
  });

  test("FR-TLR-1 an invalid profile returns 400 with field errors and saves nothing", async () => {
    const { saveProfile, route } = setup();
    const res = await post(
      route,
      JSON.stringify({ ...valid, contact: { full_name: " ", email: "nope" } }),
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("invalid_profile");
    expect(Object.keys(body.field_errors).sort()).toEqual([
      "contact.email",
      "contact.full_name",
    ]);
    expect(saveProfile).not.toHaveBeenCalled();
  });

  test("FR-TLR-1 a user_id in the body is refused (the student comes from the session)", async () => {
    const { saveProfile, route } = setup();
    const res = await post(
      route,
      JSON.stringify({ ...valid, user_id: "someone-else" }),
    );
    expect(res.status).toBe(400);
    expect(saveProfile).not.toHaveBeenCalled();
  });

  test("FR-TLR-1 no profile row, or a failed save, is a plain 500", async () => {
    const none = setup({ version: null });
    expect((await post(none.route, JSON.stringify(valid))).status).toBe(500);
    const broken = setup({ fail: true });
    const res = await post(broken.route, JSON.stringify(valid));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "internal_error" });
  });
});
