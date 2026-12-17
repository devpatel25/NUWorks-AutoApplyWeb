// FR-AGT-6 / FR-AGT-2 what the feed says about the student's laptop, from the
// heartbeats it sends (agent_events) and the paired devices. Pure functions,
// so the banner only shows them.
import { z } from "zod";

export const LAPTOP_MESSAGES = {
  unpaired: "No laptop is paired yet, so nothing is checking NUworks for you.",
  waiting:
    "Your laptop is paired but hasn't checked in yet. Its first check can take a while. If it isn't running, run this on your laptop:",
  onlineNoCheck: "Laptop online. It hasn't finished a NUworks check yet.",
  login:
    "Your NUworks login on your laptop ran out, so it can't check for postings. Log in again by running this on your laptop:",
  loginStopped:
    "Your NUworks login on your laptop ran out, and the laptop stopped checking. Log in again, then start it, by running these on your laptop:",
  loadFailed: "Couldn't check on your laptop.",
} as const;

export type LaptopStatus = {
  kind: "unpaired" | "waiting" | "login" | "online" | "offline";
  tone: "ok" | "warn";
  text: string;
  /** A command to run on the laptop (agent/src/nuworks_agent/cli.py). */
  command?: string;
  link?: { href: string; label: string };
};

const DEFAULT_INTERVAL_MIN = 30;
const GRACE_MIN = 5;
const MINUTE = 60_000;

const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "America/New_York",
});

const time = (iso: unknown): number | null => {
  if (typeof iso !== "string") return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

/** "just now", "5 min ago", "3 h ago", then "on Dec 14". */
export function timeAgo(iso: string, now: Date): string {
  const t = time(iso);
  if (t === null) return "at an unknown time";
  const minutes = Math.floor((now.getTime() - t) / MINUTE);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `on ${DAY.format(t)}`;
}

const Heartbeat = z.object({
  created_at: z.string(),
  detail: z.looseObject({
    last_scrape_at: z.string().nullish(),
    nuworks_session: z.string().optional(),
  }),
});

const Device = z.object({ id: z.string(), revoked_at: z.string().nullable() });

export function laptopStatus(
  input: { devices: unknown[]; heartbeat: unknown; checkIntervalMin: unknown },
  now: Date,
): LaptopStatus {
  const active = input.devices.some((d) => {
    const parsed = Device.safeParse(d);
    return parsed.success && parsed.data.revoked_at === null;
  });
  if (!active) {
    return {
      kind: "unpaired",
      tone: "warn",
      text: LAPTOP_MESSAGES.unpaired,
      link: { href: "/pair", label: "Pair your laptop" },
    };
  }

  const parsed = Heartbeat.safeParse(input.heartbeat);
  const seen = parsed.success ? time(parsed.data.created_at) : null;
  if (!parsed.success || seen === null) {
    return {
      kind: "waiting",
      tone: "warn",
      text: LAPTOP_MESSAGES.waiting,
      command: "agent run",
    };
  }
  const { detail, created_at } = parsed.data;

  // The laptop checks in once a pass, every check interval plus up to 25%
  // jitter (runner.py), so allow two intervals plus a little.
  const interval =
    Number.isInteger(input.checkIntervalMin) &&
    (input.checkIntervalMin as number) > 0
      ? (input.checkIntervalMin as number)
      : DEFAULT_INTERVAL_MIN;
  const windowMs = (2 * interval + GRACE_MIN) * MINUTE;
  const stale = now.getTime() - seen > windowMs;

  // FR-AGT-2: the laptop keeps reporting "expired" until the student logs in
  // again. If it has also stopped, logging in alone won't start it.
  if (detail.nuworks_session === "expired") {
    return stale
      ? {
          kind: "login",
          tone: "warn",
          text: LAPTOP_MESSAGES.loginStopped,
          command: "agent login\nagent run",
        }
      : {
          kind: "login",
          tone: "warn",
          text: LAPTOP_MESSAGES.login,
          command: "agent login",
        };
  }

  if (stale) {
    return {
      kind: "offline",
      tone: "warn",
      text: `Laptop offline. Last seen ${timeAgo(created_at, now)}. To start it again, run this on your laptop:`,
      command: "agent run",
    };
  }

  const checked = detail.last_scrape_at;
  return {
    kind: "online",
    tone: "ok",
    text:
      typeof checked === "string" && time(checked) !== null
        ? `Laptop online. Last checked NUworks ${timeAgo(checked, now)}.`
        : LAPTOP_MESSAGES.onlineNoCheck,
  };
}
