// FR-TLR-1 POST /api/profile: save the signed-in student's profile.
import { makeProfileRoute } from "../../../lib/profile-route";
import { saveProfileAsUser } from "../../../lib/profile-save";
import { lookupUser } from "../../../lib/supabase-user";

export const POST = makeProfileRoute({
  lookupUser,
  saveProfile: saveProfileAsUser,
});
