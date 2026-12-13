// FR-TLR-1 profile form helpers: form text <-> Profile, field errors, saved copy.
// Fictional data only.
import { describe, expect, test } from "vitest";
import type { Profile } from "@nuworks/contract";
import {
  EMPTY_DRAFT,
  draftToProfile,
  errorAt,
  loadSavedProfile,
  profileToDraft,
  saveProfileLocally,
  clearSavedProfile,
  validateDraft,
  type ProfileDraft,
} from "../src/lib/profile-form";

const profile: Profile = {
  contact: {
    full_name: "Jordan Demo",
    email: "jordan.demo@example.com",
    phone: null,
    location: "Boston, MA",
  },
  links: [{ label: "GitHub", url: "https://github.com/demo-student" }],
  education: [
    {
      school: "Northeastern University",
      degree: "BS",
      field_of_study: "Computer Science",
      start_date: "2024-09",
      end_date: "2028-05",
      gpa: 3.7,
      coursework: ["Algorithms", "Databases"],
    },
  ],
  experience: [
    {
      company: "Fictional Robotics Inc",
      title: "Software Engineering Co-op",
      location: null,
      start_date: "2025-01",
      end_date: null,
      bullets: ["Built test tooling.", "Cut flaky tests by half."],
    },
  ],
  skills: ["Python", "SQL"],
};

const draft: ProfileDraft = {
  contact: {
    full_name: "  Jordan Demo ",
    email: " jordan.demo@example.com",
    phone: "  ",
    location: "Boston, MA",
  },
  links: [{ label: "GitHub ", url: " https://github.com/demo-student" }],
  education: [
    {
      school: "Northeastern University",
      degree: "BS",
      field_of_study: "Computer Science",
      start_date: "2024-09",
      end_date: "2028-05",
      gpa: " 3.7 ",
      coursework: "Algorithms, , Databases,",
    },
  ],
  experience: [
    {
      company: "Fictional Robotics Inc",
      title: "Software Engineering Co-op",
      location: "",
      start_date: "2025-01",
      end_date: "",
      bullets: "Built test tooling.\n\n  Cut flaky tests by half.  \n",
    },
  ],
  skills: "Python,  SQL , ",
};

describe("AC-1 form text becomes a clean profile", () => {
  test("FR-TLR-1 trims text, splits lists and turns blanks into null", () =>
    expect(draftToProfile(draft)).toEqual(profile));

  test("FR-TLR-1 a saved profile loads back into the form unchanged", () =>
    expect(draftToProfile(profileToDraft(profile))).toEqual(profile));

  test("FR-TLR-1 a GPA that is not a number gets a plain error", () => {
    const result = validateDraft({
      ...draft,
      education: [{ ...draft.education[0]!, gpa: "3,7" }],
    });
    expect(result.ok ? {} : result.errors).toEqual({
      "education.0.gpa": "Must be a number, like 3.7",
    });
  });
});

describe("AC-2 invalid input gives an error per field", () => {
  test("FR-TLR-1 an empty form needs a name and an email", () => {
    const result = validateDraft(EMPTY_DRAFT);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(Object.keys(result.errors).sort()).toEqual([
        "contact.email",
        "contact.full_name",
      ]);
  });

  test("FR-TLR-1 an end date before the start is reported on that job", () => {
    const result = validateDraft({
      ...draft,
      experience: [{ ...draft.experience[0]!, end_date: "2024-12" }],
    });
    expect(result.ok ? {} : result.errors).toEqual({
      "experience.0.end_date": "End date is before start date",
    });
  });

  test("FR-TLR-1 a valid form returns the profile", () =>
    expect(validateDraft(draft)).toEqual({ ok: true, profile }));
});

describe("AC-3 errorAt finds the message for one form box", () => {
  const errors = {
    "skills.2": "Duplicate skill",
    "experience.0.bullets.1": "Required",
    "contact.email": "Invalid email address",
  };
  test("FR-TLR-1 exact path", () =>
    expect(errorAt(errors, "contact.email")).toBe("Invalid email address"));
  test("FR-TLR-1 a list item error shows on the list's box", () => {
    expect(errorAt(errors, "skills")).toBe("Duplicate skill");
    expect(errorAt(errors, "experience.0.bullets")).toBe("Required");
  });
  test("FR-TLR-1 no error, and no match on a longer name", () => {
    expect(errorAt(errors, "contact.full_name")).toBeUndefined();
    expect(errorAt({ skills_extra: "x" }, "skills")).toBeUndefined();
  });
});

describe("AC-4 the saved copy on this device reloads", () => {
  const memory = () => {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
  };

  test("FR-TLR-1 clearing the draft removes it, even if storage is blocked", () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
    saveProfileLocally(store, profile);
    clearSavedProfile(store);
    expect(loadSavedProfile(store)).toBeNull();
    const blocked = {
      removeItem: () => {
        throw new Error("SecurityError");
      },
    };
    expect(() => clearSavedProfile(blocked)).not.toThrow();
  });
  test("FR-TLR-1 save then load returns the same profile", () => {
    const store = memory();
    saveProfileLocally(store, profile);
    expect(loadSavedProfile(store)).toEqual(profile);
  });
  test("FR-TLR-1 blocked storage never throws", () => {
    const blocked = {
      getItem: (): string | null => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(() => saveProfileLocally(blocked, profile)).not.toThrow();
    expect(saveProfileLocally(blocked, profile)).toBe(false);
    expect(saveProfileLocally(memory(), profile)).toBe(true);
    expect(loadSavedProfile(blocked)).toBeNull();
  });
  test("FR-TLR-1 nothing saved loads as null", () =>
    expect(loadSavedProfile(memory())).toBeNull());
  test("FR-TLR-1 a corrupt or outdated saved copy loads as null", () => {
    const store = memory();
    store.setItem("nuworks.profile", "{not json");
    expect(loadSavedProfile(store)).toBeNull();
    store.setItem("nuworks.profile", JSON.stringify({ name: "old shape" }));
    expect(loadSavedProfile(store)).toBeNull();
  });
});
