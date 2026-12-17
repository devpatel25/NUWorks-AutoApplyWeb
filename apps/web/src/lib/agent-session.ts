// FR-AGT-2 rules for the "NUworks session expired" banner and the pair
// page's copy text. The components only show what these return.
export type LatestHeartbeat = {
  createdAt: string;
  nuworksSession: "ok" | "expired";
};

export const ONLINE_WINDOW_MS = 3 * 60_000;
export const BANNER_TEXT = "Your NUworks session expired. Please log in again.";
export const LOGIN_BUTTON_LABEL = "Log in to NUworks (opens on your laptop)";
export const LOGIN_FAILED_MESSAGE =
  "Couldn't send the login request. Please try again.";

export const pairInstallSteps = [
  "Install uv (https://docs.astral.sh/uv/).",
  "Download the agent repo from GitHub.",
  "In a terminal, run cd agent.",
];
export const PAIR_EXPLAINER =
  "This one command logs in to NUworks and starts the agent in the background.";

/** True when the heartbeat is under 3 minutes old; null or junk is offline. */
export function isAgentOnline(
  lastHeartbeatIso: string | null,
  now: Date,
): boolean {
  if (!lastHeartbeatIso) return false;
  const at = Date.parse(lastHeartbeatIso);
  return Number.isFinite(at) && now.getTime() - at < ONLINE_WINDOW_MS;
}

export function sessionExpired(latest: LatestHeartbeat | null): boolean {
  return latest?.nuworksSession === "expired";
}

export function loginRequestMessage(online: boolean): string {
  return online
    ? "Login window opened on your laptop. Finish SSO and Duo there."
    : "Your laptop agent is offline. Open your laptop; the login window appears when it wakes.";
}
