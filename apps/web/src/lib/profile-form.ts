// FR-TLR-1 stub (red step): wrong but well-typed values.
import type { Profile } from "@nuworks/contract";

type Contact = {
  full_name: string;
  email: string;
  phone: string;
  location: string;
};
export type ProfileDraft = {
  contact: Contact;
  links: { label: string; url: string }[];
  education: {
    school: string;
    degree: string;
    field_of_study: string;
    start_date: string;
    end_date: string;
    gpa: string;
    coursework: string;
  }[];
  experience: {
    company: string;
    title: string;
    location: string;
    start_date: string;
    end_date: string;
    bullets: string;
  }[];
  skills: string;
};
export type FieldErrors = Record<string, string>;
type Store = Pick<Storage, "getItem" | "setItem">;

export const EMPTY_DRAFT: ProfileDraft = {
  contact: { full_name: "", email: "", phone: "", location: "" },
  links: [],
  education: [],
  experience: [],
  skills: "",
};
export const draftToProfile = (_d: ProfileDraft): unknown => ({});
export const profileToDraft = (_p: Profile): ProfileDraft => EMPTY_DRAFT;
export const validateDraft = (
  _d: ProfileDraft,
): { ok: true; profile: Profile } | { ok: false; errors: FieldErrors } => ({
  ok: false,
  errors: {},
});
export const errorAt = (_e: FieldErrors, _path: string): string | undefined =>
  undefined;
export const saveProfileLocally = (_s: Store, _p: Profile): void => {};
export const loadSavedProfile = (_s: Store): Profile | null => null;
