// FR-TLR-1 POST /api/profile. Red-test stub.
import type { Profile } from "@nuworks/contract";
import type { UserLookup } from "./pairing-code-route";

/** Save as the student (their token, RLS); the new profile_version, or null. */
export type SaveProfile = (
  accessToken: string,
  userId: string,
  profile: Profile,
) => Promise<number | null>;

export const makeProfileRoute =
  (deps: { lookupUser: UserLookup; saveProfile: SaveProfile }) =>
  async (req: Request): Promise<Response> => {
    void deps;
    void req;
    return Response.json({ ok: true, persisted: false });
  };
