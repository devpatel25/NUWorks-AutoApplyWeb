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
  // ponytail: nothing is stored yet, and the reply says so (persisted: false),
  // so the page never calls it saved. Once sign-in (#9) and the profiles table
  // (#4) exist: take user_id from the Supabase cookie session only (never the
  // body, never the service role key), return 401 without a session, save to
  // profiles.profile_json under RLS, bump profile_version, reply persisted: true.
  return Response.json({ ok: true, persisted: false });
}
