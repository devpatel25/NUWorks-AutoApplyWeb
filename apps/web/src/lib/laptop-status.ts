// FR-AGT-6 / FR-AGT-2 laptop status rules. Red-phase stub: wrong values.
export const LAPTOP_MESSAGES = {
  unpaired: "stub-unpaired",
  waiting: "stub-waiting",
  onlineNoCheck: "stub-onlineNoCheck",
  login: "stub-login",
  loadFailed: "stub-loadFailed",
} as const;

export type LaptopStatus = {
  kind: "unpaired" | "waiting" | "login" | "online" | "offline";
  tone: "ok" | "warn";
  text: string;
  /** A command to run on the laptop. */
  command?: string;
  link?: { href: string; label: string };
};

export function timeAgo(iso: string, now: Date): string {
  void iso;
  void now;
  return "";
}

export function laptopStatus(
  input: { devices: unknown[]; heartbeat: unknown; checkIntervalMin: unknown },
  now: Date,
): LaptopStatus {
  void input;
  void now;
  return { kind: "waiting", tone: "ok", text: "" };
}
