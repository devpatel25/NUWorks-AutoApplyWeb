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
  profile: { title: "", body: "" },
  install: { title: "", body: "" },
  pair: { title: "", body: "" },
  github: { title: "", body: "" },
  filters: { title: "", body: "" },
  extras: { title: "", body: "" },
};

/** A saved setup_step; missing or unknown values start at the first step. */
export function parseProgress(raw: string | null | undefined): Progress {
  void raw;
  return SETUP_DONE;
}

/** 1-based step number shown as "Step N of 6"; done counts as past the last. */
export function stepNumber(progress: Progress): number {
  void progress;
  return 0;
}

/** Progress after finishing `step`. Never moves saved progress backwards. */
export function advance(progress: Progress, step: SetupStep): Progress {
  void step;
  return progress;
}

export function previousStep(step: SetupStep): SetupStep | null {
  void step;
  return null;
}

/** Students may reopen finished steps and the current one, never skip ahead. */
export function canOpen(progress: Progress, step: SetupStep): boolean {
  void progress;
  void step;
  return true;
}

/** Where the app sends a student when it opens. */
export function startPath(
  signedIn: boolean,
  progress: Progress,
): "/sign-in" | "/setup" | "/feed" {
  void signedIn;
  void progress;
  return "/setup";
}
