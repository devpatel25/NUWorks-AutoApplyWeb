// FR-ONB-2 setup wizard rules: the step order (setup spec 5.2), where a saved
// profiles.setup_step resumes, and where a student goes when the app opens.
// Pure functions, so the wizard component only shows them.

export const SETUP_STEPS = [
  "profile",
  "install",
  "pair",
  "github",
  "filters",
  "extras",
] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** profiles.setup_step once every step is done. */
export const SETUP_DONE = "feed";
export type Progress = SetupStep | typeof SETUP_DONE;

export type StepInfo = {
  title: string;
  body: string;
  link?: { href: string; label: string };
};

export const STEP_INFO: Record<SetupStep, StepInfo> = {
  profile: {
    title: "Your profile",
    body: "Your education, experience and skills. Every tailored resume is built only from what you enter here.",
    link: { href: "/profile", label: "Open your profile" },
  },
  install: {
    title: "Install the app",
    body: "On your phone, open this site, tap Share, then Add to Home Screen, and open the app from there. Alerts for new matches come in a later update.",
  },
  pair: {
    title: "Pair your laptop",
    body: "The agent on your laptop does the NUworks work. Get a one-time code, run the pair command on your laptop, and it shows up in your list.",
    link: { href: "/pair", label: "Open the pairing screen" },
  },
  github: {
    title: "Pick your GitHub projects",
    body: "Add your GitHub username and any projects that aren't on GitHub. Once your laptop has read your public repos, tick which ones count.",
    link: { href: "/projects", label: "Open your projects" },
  },
  filters: {
    title: "Choose NUworks filters",
    body: "These are NUworks' own filters. They show up here after your laptop agent signs in to NUworks.",
  },
  extras: {
    title: "Fine-tune your matches",
    body: "How recent postings must be, keywords and companies to skip, how often to check, and quiet hours.",
    link: { href: "/filters", label: "Open your filters" },
  },
};

const ORDER: readonly Progress[] = [...SETUP_STEPS, SETUP_DONE];
const indexOf = (progress: Progress) => ORDER.indexOf(progress);

/** A saved setup_step; missing or unknown values start at the first step. */
export function parseProgress(raw: string | null | undefined): Progress {
  const found = ORDER.find((p) => p === raw);
  return found ?? SETUP_STEPS[0];
}

/** 1-based step number shown as "Step N of 6"; done counts as past the last. */
export function stepNumber(progress: Progress): number {
  return indexOf(progress) + 1;
}

/** Progress after finishing `step`. Never moves saved progress backwards. */
export function advance(progress: Progress, step: SetupStep): Progress {
  const next = ORDER[indexOf(step) + 1] ?? SETUP_DONE;
  return indexOf(next) > indexOf(progress) ? next : progress;
}

export function nextStep(step: SetupStep): SetupStep | null {
  return SETUP_STEPS[SETUP_STEPS.indexOf(step) + 1] ?? null;
}

export function previousStep(step: SetupStep): SetupStep | null {
  return SETUP_STEPS[SETUP_STEPS.indexOf(step) - 1] ?? null;
}

/** Students may reopen finished steps and the current one, never skip ahead. */
export function canOpen(progress: Progress, step: SetupStep): boolean {
  return indexOf(step) <= indexOf(progress);
}

/** Where the app sends a student when it opens. */
export function startPath(
  signedIn: boolean,
  progress: Progress,
): "/sign-in" | "/setup" | "/feed" {
  if (!signedIn) return "/sign-in";
  return progress === SETUP_DONE ? "/feed" : "/setup";
}
