// FR-TLR-1 POST /api/profile: validate with the shared Profile schema and
// return 400 with one error per field (CLAUDE.md: Zod on every route).
import { Profile } from "@nuworks/contract";
import { fieldErrors } from "../../../lib/profile-form";

export async function POST(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const result = Profile.safeParse(body);
  if (!result.success)
    return Response.json(
      {
        error: "invalid_profile",
        field_errors: fieldErrors(result.error.issues),
      },
      { status: 400 },
    );
  // ponytail: nothing is stored yet. Once sign-in (#9) and the profiles table
  // (#4) exist, require a session (401 without one) and save to
  // profiles.profile_json under RLS, bumping profile_version.
  return Response.json({ ok: true });
}
