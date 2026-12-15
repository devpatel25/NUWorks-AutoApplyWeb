// FR-TLR-1 POST /api/profile: save the signed-in student's profile. The
// student comes from their Supabase access token, never the body; the body is
// checked with the shared Profile schema (400 with one error per field); the
// save runs with the student's own token, so RLS decides. Nothing is logged:
// the body is resume content.
import { Profile } from "@nuworks/contract";
import { unauthorized } from "./agent-auth";
import type { UserLookup } from "./pairing-code-route";
import { fieldErrors } from "./profile-form";

/** Save as the student (their token, RLS); the new profile_version, or null. */
export type SaveProfile = (
  accessToken: string,
  userId: string,
  profile: Profile,
) => Promise<number | null>;

const BEARER = /^bearer ([\x21-\x7e]+)$/i;

export const makeProfileRoute =
  ({
    lookupUser,
    saveProfile,
  }: {
    lookupUser: UserLookup;
    saveProfile: SaveProfile;
  }) =>
  async (req: Request): Promise<Response> => {
    try {
      const token = BEARER.exec(req.headers.get("authorization") ?? "")?.[1];
      if (!token) return unauthorized();
      const userId = await lookupUser(token);
      if (!userId) return unauthorized();

      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return Response.json({ error: "invalid_json" }, { status: 400 });
      }
      // Strict: unknown keys such as user_id are refused.
      const result = Profile.safeParse(body);
      if (!result.success)
        return Response.json(
          {
            error: "invalid_profile",
            field_errors: fieldErrors(result.error.issues),
          },
          { status: 400 },
        );

      const version = await saveProfile(token, userId, result.data);
      // Every student gets a profiles row at sign-up (#25), so none is a fault.
      if (version === null) throw new Error("no profile row");
      return Response.json({
        ok: true,
        persisted: true,
        profile_version: version,
      });
    } catch {
      return Response.json({ error: "internal_error" }, { status: 500 });
    }
  };
