// FR-TLR-8 rules for the projects page: the GitHub username, the list of
// GitHub and manual projects, and the manual project form.
import { describe, expect, test } from "vitest";
import {
  PROJECTS_MESSAGES,
  buildProjects,
  emptyManualForm,
  parseGithubUsername,
  parseManual,
} from "../src/lib/projects";
import { STEP_INFO } from "../src/lib/setup";

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

describe("FR-TLR-8 parseGithubUsername", () => {
  test("FR-TLR-8 a valid name is trimmed", () => {
    expect(parseGithubUsername("  octo-cat ")).toEqual({
      ok: true,
      username: "octo-cat",
    });
  });

  test("FR-TLR-8 an empty box clears the name", () => {
    expect(parseGithubUsername("   ")).toEqual({ ok: true, username: null });
  });

  test.each([
    "-octo",
    "octo-",
    "oc--to",
    "has space",
    "under_score",
    "a".repeat(40),
    "octo/cat",
  ])("FR-TLR-8 %j is not a GitHub username", (raw) => {
    expect(parseGithubUsername(raw)).toEqual({
      ok: false,
      error: PROJECTS_MESSAGES.badUsername,
    });
  });

  test("FR-TLR-8 39 characters is the longest name", () => {
    expect(parseGithubUsername("a".repeat(39)).ok).toBe(true);
  });
});

describe("FR-TLR-8 buildProjects", () => {
  const rows = [
    {
      id: ID(1),
      source: "github",
      repo_full_name: "octo/zeta-bot",
      title: "zeta-bot",
      summary: { description: "A robot that sorts mail." },
      ticked: true,
    },
    {
      id: ID(2),
      source: "manual",
      repo_full_name: null,
      title: "Study Group Scheduler",
      summary: {
        what_built: "Finds shared free time.",
        tech: ["TypeScript", "React"],
        role: null,
        links: ["https://example.com/demo"],
      },
      ticked: false,
    },
    {
      id: ID(3),
      source: "github",
      repo_full_name: "octo/alpha",
      title: "alpha",
      summary: null,
      ticked: false,
    },
    // Unreadable rows are left out, not shown half-broken.
    { id: "not-a-uuid", source: "github", title: "x", ticked: true },
    { id: ID(4), source: "other", title: "y", ticked: true },
  ];

  test("FR-TLR-8 splits GitHub and manual projects, sorted by title", () => {
    const built = buildProjects(rows);
    expect(built.github).toEqual([
      {
        id: ID(3),
        title: "alpha",
        repo: "octo/alpha",
        description: null,
        ticked: false,
      },
      {
        id: ID(1),
        title: "zeta-bot",
        repo: "octo/zeta-bot",
        description: "A robot that sorts mail.",
        ticked: true,
      },
    ]);
    expect(built.manual).toEqual([
      {
        id: ID(2),
        title: "Study Group Scheduler",
        ticked: false,
        form: {
          title: "Study Group Scheduler",
          what_built: "Finds shared free time.",
          tech: "TypeScript, React",
          role: "",
          links: "https://example.com/demo",
        },
      },
    ]);
  });

  test("FR-TLR-8 a manual row with an odd summary still opens with what it has", () => {
    const built = buildProjects([
      {
        id: ID(5),
        source: "manual",
        repo_full_name: null,
        title: "Old entry",
        summary: { what_built: 42, tech: "C" },
        ticked: true,
      },
    ]);
    expect(built.manual[0]?.form).toEqual({
      ...emptyManualForm(),
      title: "Old entry",
    });
  });

  test("FR-TLR-8 a non-list input gives empty lists", () => {
    expect(buildProjects(null)).toEqual({ github: [], manual: [] });
  });
});

describe("FR-TLR-8 parseManual", () => {
  const form = {
    title: "  Study Group Scheduler ",
    what_built: " Finds shared free time. ",
    tech: "TypeScript, react\nReact,, Postgres ",
    role: "  ",
    links: "https://example.com/demo\n\n https://example.com/code ",
  };

  test("FR-TLR-8 a good entry becomes the title and summary to save", () => {
    expect(parseManual(form)).toEqual({
      ok: true,
      title: "Study Group Scheduler",
      summary: {
        what_built: "Finds shared free time.",
        tech: ["TypeScript", "react", "Postgres"],
        role: null,
        links: ["https://example.com/demo", "https://example.com/code"],
      },
    });
  });

  test("FR-TLR-8 a role is kept when given", () => {
    const parsed = parseManual({ ...form, role: " Team lead " });
    expect(parsed.ok && parsed.summary.role).toBe("Team lead");
  });

  test("FR-TLR-8 missing title and description are marked", () => {
    const parsed = parseManual({ ...form, title: " ", what_built: "" });
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.title).toBe("Required");
    expect(parsed.errors.what_built).toBe("Required");
  });

  test("FR-TLR-8 a link must be https", () => {
    const parsed = parseManual({ ...form, links: "http://example.com" });
    expect(!parsed.ok && parsed.errors.links).toBe(
      "Must be an https:// web address",
    );
  });

  test("FR-TLR-8 too much text is marked on its field", () => {
    const parsed = parseManual({ ...form, what_built: "x".repeat(2001) });
    expect(!parsed.ok && parsed.errors.what_built).toBeTruthy();
  });
});

describe("FR-TLR-8 setup step", () => {
  test("FR-TLR-8 the GitHub step opens the projects page", () => {
    expect(STEP_INFO.github.link?.href).toBe("/projects");
  });
});
