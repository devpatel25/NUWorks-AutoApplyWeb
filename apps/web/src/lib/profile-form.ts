// FR-TLR-1 profile form helpers. Pure: the page only wires these to inputs.
// The form holds plain text (dates as YYYY-MM, lists as comma- or
// line-separated text); the shared Profile schema checks the cleaned result.
import { Profile } from "@nuworks/contract";

export type ProfileDraft = {
  contact: {
    full_name: string;
    email: string;
    phone: string;
    location: string;
  };
  links: { label: string; url: string }[];
  education: {
    school: string;
    degree: string;
    field_of_study: string;
    start_date: string;
    end_date: string; // "" = not finished
    gpa: string;
    coursework: string; // comma-separated
  }[];
  experience: {
    company: string;
    title: string;
    location: string;
    start_date: string;
    end_date: string; // "" = current job
    bullets: string; // one per line
  }[];
  skills: string; // comma-separated
};
/** Error message per field path, e.g. "experience.0.end_date". */
export type FieldErrors = Record<string, string>;
type Store = Pick<Storage, "getItem" | "setItem">;

export const EMPTY_DRAFT: ProfileDraft = {
  contact: { full_name: "", email: "", phone: "", location: "" },
  links: [],
  education: [],
  experience: [],
  skills: "",
};

const orNull = (s: string) => s.trim() || null;
const split = (s: string, by: RegExp) =>
  s
    .split(by)
    .map((x) => x.trim())
    .filter(Boolean);

/** Form text to profile input. Not yet validated: run it through Profile. */
export const draftToProfile = (d: ProfileDraft): unknown => ({
  contact: {
    full_name: d.contact.full_name.trim(),
    email: d.contact.email.trim(),
    phone: orNull(d.contact.phone),
    location: orNull(d.contact.location),
  },
  links: d.links.map((l) => ({ label: l.label.trim(), url: l.url.trim() })),
  education: d.education.map((e) => ({
    school: e.school.trim(),
    degree: e.degree.trim(),
    field_of_study: orNull(e.field_of_study),
    start_date: e.start_date.trim(),
    end_date: orNull(e.end_date),
    // "abc" becomes NaN, which the schema rejects (never silently dropped).
    gpa: e.gpa.trim() ? Number(e.gpa) : null,
    coursework: split(e.coursework, /,/),
  })),
  experience: d.experience.map((x) => ({
    company: x.company.trim(),
    title: x.title.trim(),
    location: orNull(x.location),
    start_date: x.start_date.trim(),
    end_date: orNull(x.end_date),
    bullets: split(x.bullets, /\n/),
  })),
  skills: split(d.skills, /,/),
});

export const profileToDraft = (p: Profile): ProfileDraft => ({
  contact: {
    full_name: p.contact.full_name,
    email: p.contact.email,
    phone: p.contact.phone ?? "",
    location: p.contact.location ?? "",
  },
  links: p.links.map((l) => ({ ...l })),
  education: p.education.map((e) => ({
    school: e.school,
    degree: e.degree,
    field_of_study: e.field_of_study ?? "",
    start_date: e.start_date,
    end_date: e.end_date ?? "",
    gpa: e.gpa == null ? "" : String(e.gpa),
    coursework: e.coursework.join(", "),
  })),
  experience: p.experience.map((x) => ({
    company: x.company,
    title: x.title,
    location: x.location ?? "",
    start_date: x.start_date,
    end_date: x.end_date ?? "",
    bullets: x.bullets.join("\n"),
  })),
  skills: p.skills.join(", "),
});

/** First message per field path; "_form" for errors on the whole body. */
export const fieldErrors = (
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): FieldErrors => {
  const out: FieldErrors = {};
  for (const i of issues) out[i.path.join(".") || "_form"] ??= i.message;
  return out;
};

export const validateDraft = (
  d: ProfileDraft,
): { ok: true; profile: Profile } | { ok: false; errors: FieldErrors } => {
  const result = Profile.safeParse(draftToProfile(d));
  if (result.success) return { ok: true, profile: result.data };
  // A typed GPA like "3,7" arrives as NaN; say so in plain words.
  const issues = result.error.issues.map((i) =>
    i.code === "invalid_type" && i.path.at(-1) === "gpa"
      ? { ...i, message: "Must be a number, like 3.7" }
      : i,
  );
  return { ok: false, errors: fieldErrors(issues) };
};

/** The error for one form box: its own path or any item inside it. */
export const errorAt = (
  errors: FieldErrors,
  path: string,
): string | undefined =>
  errors[path] ??
  Object.entries(errors).find(([k]) => k.startsWith(`${path}.`))?.[1];

// ponytail: device-only copy until sign-in (#9) and the profiles table (#4)
// exist; then the route saves to profiles.profile_json and this goes away.
const KEY = "nuworks.profile";

/** False when the browser blocks or fills up storage. */
export const saveProfileLocally = (store: Store, p: Profile): boolean => {
  try {
    store.setItem(KEY, JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
};

/** Removes the device draft (Clear draft, or once the account holds it). */
export const clearSavedProfile = (store: Pick<Storage, "removeItem">): void => {
  try {
    store.removeItem(KEY);
  } catch {
    // Blocked storage holds no draft to remove.
  }
};

export const loadSavedProfile = (store: Store): Profile | null => {
  try {
    const result = Profile.safeParse(JSON.parse(store.getItem(KEY) ?? "null"));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
};
