// FR-TLR-1 structured profile (the "base resume") and FR-TLR-8 manual project entries.
// Specs: setup-and-job-feed-design 5.2 and 5.5, tailor-to-submit-design 5.2 and 5.3.
// Fictional data only.
import { describe, expect, test } from "vitest";
import { ManualProject, Profile } from "../src/profile";

const fullProfile = {
  contact: {
    full_name: "Jordan Demo",
    email: "jordan.demo@example.com",
    phone: "+1 617 555 0100",
    location: "Boston, MA",
  },
  links: [
    { label: "GitHub", url: "https://github.com/demo-student" },
    { label: "Portfolio", url: "https://demo.example.com/work?tab=1#top" },
  ],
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
      location: "Boston, MA",
      start_date: "2025-01",
      end_date: "2025-06",
      bullets: ["Built test tooling for warehouse robots in Python."],
    },
  ],
  skills: ["Python", "TypeScript", "SQL"],
};

const minimalProfile = {
  contact: { full_name: "Jordan Demo", email: "jordan.demo@example.com" },
  links: [],
  education: [],
  experience: [],
  skills: [],
};

const school = fullProfile.education[0]!;
const job = fullProfile.experience[0]!;

const withContact = (c: object) => ({
  ...fullProfile,
  contact: { ...fullProfile.contact, ...c },
});
const withLink = (url: string) => ({
  ...fullProfile,
  links: [{ label: "Site", url }],
});
const withJob = (j: object) => ({
  ...fullProfile,
  experience: [{ ...job, ...j }],
});
const withSchool = (s: object) => ({
  ...fullProfile,
  education: [{ ...school, ...s }],
});

const ok = (v: unknown) => expect(Profile.safeParse(v).success).toBe(true);
const bad = (v: unknown) => expect(Profile.safeParse(v).success).toBe(false);
const errorPaths = (v: unknown) =>
  (Profile.safeParse(v).error?.issues ?? []).map((i) => i.path.join("."));

describe("AC-1 valid profiles parse", () => {
  test("FR-TLR-1 a full profile parses", () => ok(fullProfile));
  test("FR-TLR-1 a minimal profile (name, email, empty lists) parses", () =>
    ok(minimalProfile));
  test("FR-TLR-1 optional fields accept null (Pydantic sends null)", () =>
    ok({
      ...withContact({ phone: null, location: null }),
      education: [{ ...school, field_of_study: null, gpa: null }],
      experience: [{ ...job, location: null }],
    }));
});

describe("AC-2 contact", () => {
  test("FR-TLR-1 a blank name is rejected", () =>
    bad(withContact({ full_name: "   " })));
  test("FR-TLR-1 a missing email is rejected", () =>
    bad({ ...fullProfile, contact: { full_name: "Jordan Demo" } }));
  test("FR-TLR-1 a malformed email is rejected", () =>
    bad(withContact({ email: "jordan.demo" })));
});

describe("AC-3 links are https web addresses", () => {
  test.each([
    "http://demo.example.com",
    "javascript:alert(1)",
    "https://user@evil.example/",
    "https://localhost/",
    "https://demo.example.com/a b",
    "demo.example.com",
    "https://demo.example.com:99999/",
    "https://-.-/",
    "https://demo-.example.com/",
  ])("FR-TLR-1 rejects link %s", (url) => bad(withLink(url)));

  test("FR-TLR-1 at most 10 links", () =>
    bad({
      ...fullProfile,
      links: Array.from({ length: 11 }, (_, n) => ({
        label: `L${n}`,
        url: `https://demo.example.com/${n}`,
      })),
    }));
});

describe("AC-4 dates are YYYY-MM and end on or after start", () => {
  test.each(["2026-13", "2026-1", "26-01", "2026-01-15", ""])(
    "FR-TLR-1 rejects start_date %j",
    (start_date) => bad(withJob({ start_date })),
  );
  test("FR-TLR-1 end before start is rejected on end_date", () =>
    expect(
      errorPaths(withJob({ start_date: "2025-06", end_date: "2025-01" })),
    ).toEqual(["experience.0.end_date"]));
  test("FR-TLR-1 end before start is rejected for education too", () =>
    bad(withSchool({ start_date: "2028-09", end_date: "2028-05" })));
  test("FR-TLR-1 end in the same month is fine", () =>
    ok(withJob({ start_date: "2025-01", end_date: "2025-01" })));
  test("FR-TLR-1 a missing end_date also means current", () => {
    const current = Object.fromEntries(
      Object.entries(job).filter(([key]) => key !== "end_date"),
    );
    ok({ ...fullProfile, experience: [current] });
  });
  test("FR-TLR-1 end_date null means current", () =>
    ok(withJob({ end_date: null })));
});

describe("AC-5 experience bullets", () => {
  test("FR-TLR-1 at least one bullet", () => bad(withJob({ bullets: [] })));
  test("FR-TLR-1 at most 10 bullets", () =>
    bad(
      withJob({ bullets: Array.from({ length: 11 }, (_, n) => `Did ${n}`) }),
    ));
  test("FR-TLR-1 a blank bullet is rejected", () =>
    bad(withJob({ bullets: ["  "] })));
  test("FR-TLR-1 a bullet over 500 characters is rejected", () =>
    bad(withJob({ bullets: ["x".repeat(501)] })));
});

describe("AC-6 GPA is on the 4.0 scale", () => {
  test.each([-0.1, 4.01])("FR-TLR-1 rejects GPA %s", (gpa) =>
    bad(withSchool({ gpa })),
  );
  test("FR-TLR-1 accepts GPA 4.0", () => ok(withSchool({ gpa: 4 })));
});

describe("AC-7 skills", () => {
  test("FR-TLR-1 a duplicate skill (any case) is flagged on the second copy", () =>
    expect(
      errorPaths({ ...fullProfile, skills: ["Python", "SQL", "python"] }),
    ).toEqual(["skills.2"]));
  test("FR-TLR-1 at most 100 skills", () =>
    bad({
      ...fullProfile,
      skills: Array.from({ length: 101 }, (_, n) => `skill-${n}`),
    }));
});

describe("AC-8 unknown keys are rejected", () => {
  test("FR-TLR-1 at the top level, including user_id", () =>
    bad({ ...fullProfile, user_id: "3f1c2b9a-6d4e-4a8b-9c7d-1e2f3a4b5c6d" }));
  test("FR-TLR-1 inside contact", () => bad(withContact({ ssn: "x" })));
  test("FR-TLR-1 inside an experience entry", () =>
    bad(withJob({ salary: 1 })));
});

describe("AC-9 no NUL characters (Postgres jsonb cannot store them)", () => {
  test("FR-TLR-1 in a name", () => bad(withContact({ full_name: "Jo\u0000" })));
  test("FR-TLR-1 in a bullet", () => bad(withJob({ bullets: ["a\u0000b"] })));
  test("FR-TLR-1 in a link", () =>
    bad(withLink("https://a.example.com/\u0000")));
  test("FR-TLR-8 in a manual project link", () =>
    expect(
      ManualProject.safeParse({
        title: "Tracker",
        what_built: "A tracker.",
        tech: [],
        links: ["https://a.example.com/\u0000"],
      }).success,
    ).toBe(false));
});

describe("AC-10 FR-TLR-8 manual project entries", () => {
  const project = {
    title: "Campus shuttle tracker",
    what_built: "A web page that shows live shuttle positions.",
    tech: ["TypeScript", "Leaflet"],
    role: "Solo",
    links: ["https://demo.example.com/shuttle"],
  };
  const okP = (v: unknown) =>
    expect(ManualProject.safeParse(v).success).toBe(true);
  const badP = (v: unknown) =>
    expect(ManualProject.safeParse(v).success).toBe(false);

  test("FR-TLR-8 a full entry parses", () => okP(project));
  test("FR-TLR-8 accepts a port and a hyphenated host", () =>
    okP({ ...project, links: ["https://my-site.example.com:8443/a"] }));
  test("FR-TLR-8 role may be null", () => okP({ ...project, role: null }));
  test("FR-TLR-8 what_built is required", () =>
    badP({ ...project, what_built: " " }));
  test("FR-TLR-8 links must be https", () =>
    badP({ ...project, links: ["http://demo.example.com"] }));
  test("FR-TLR-8 unknown keys are rejected", () =>
    badP({ ...project, stars: 5 }));
});
