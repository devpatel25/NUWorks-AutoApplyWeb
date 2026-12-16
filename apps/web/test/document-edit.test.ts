// FR-TLR-7 Redo and Edit rules, and the FR-TLR-5 warning on student edits.
// Fictional resume content in the agent's shape.
import { describe, expect, test } from "vitest";
import {
  CHANGE_MESSAGES,
  MAX_NOTE,
  applyEdits,
  editableFields,
  fieldKey,
  parseRedoNote,
  unsupportedClaims,
} from "../src/lib/document-edit";

const RESUME = {
  contact: { name: "Demo Student", city: "Boston" },
  summary: "Robotics student.",
  skills: ["Python", "ROS"],
  experience: [
    {
      employer: "Fictional Robotics",
      title: "Intern",
      start: "2025-06",
      end: "2025-08",
      bullets: ["Built a robot arm.", "Wrote tests."],
    },
  ],
  education: [
    {
      school: "Northeastern University",
      degree: "BS",
      field: "CS",
      start: "2023",
      end: "2027",
      gpa: null,
    },
  ],
};
const PROFILE = {
  experience: [{ employer: "Fictional Robotics", bullets: ["robot arm"] }],
  skills: ["Python", "ROS", "C++"],
};

describe("FR-TLR-7 editableFields", () => {
  test("FR-TLR-7 every piece of text, labelled, in document order", () => {
    expect(editableFields(RESUME).map((f) => [f.label, f.kind])).toEqual([
      ["Contact · Name", "text"],
      ["Contact · City", "text"],
      ["Summary", "text"],
      ["Skills", "lines"],
      ["Experience · Fictional Robotics · Employer", "text"],
      ["Experience · Fictional Robotics · Title", "text"],
      ["Experience · Fictional Robotics · Start", "text"],
      ["Experience · Fictional Robotics · End", "text"],
      ["Experience · Fictional Robotics · Bullets", "lines"],
      ["Education · Northeastern University · School", "text"],
      ["Education · Northeastern University · Degree", "text"],
      ["Education · Northeastern University · Field", "text"],
      ["Education · Northeastern University · Start", "text"],
      ["Education · Northeastern University · End", "text"],
    ]);
  });

  test("FR-TLR-7 lists show one entry per line, and paths point at the value", () => {
    const fields = editableFields(RESUME);
    expect(fields.find((f) => f.label === "Skills")).toEqual({
      path: ["skills"],
      label: "Skills",
      kind: "lines",
      value: "Python\nROS",
    });
    expect(fields.find((f) => f.label.endsWith("Bullets"))?.path).toEqual([
      "experience",
      0,
      "bullets",
    ]);
  });

  test("FR-TLR-7 a list with a multi-line item is edited item by item, so saving can't split it", () => {
    const content = { bullets: ["Built X\nfor Y", "Wrote Z"] };
    expect(editableFields(content)).toEqual([
      {
        path: ["bullets", 0],
        label: "Bullets · 1",
        kind: "text",
        value: "Built X\nfor Y",
      },
      {
        path: ["bullets", 1],
        label: "Bullets · 2",
        kind: "text",
        value: "Wrote Z",
      },
    ]);
    expect(
      applyEdits(content, { [fieldKey(["bullets", 1])]: "Wrote Z twice" }),
    ).toEqual({ bullets: ["Built X\nfor Y", "Wrote Z twice"] });
  });

  test("FR-TLR-7 an entry with no name is numbered", () => {
    expect(
      editableFields({ projects: [{ summary: "A thing." }] }).map(
        (f) => f.label,
      ),
    ).toEqual(["Projects · 1 · Summary"]);
  });

  test("FR-TLR-7 content that isn't an object has nothing to edit", () => {
    expect(editableFields(null)).toEqual([]);
    expect(editableFields("text")).toEqual([]);
    expect(editableFields([1, 2])).toEqual([]);
  });
});

describe("FR-TLR-7 applyEdits", () => {
  test("FR-TLR-7 puts edited text back, splits lines, and leaves the rest alone", () => {
    const edited = applyEdits(RESUME, {
      [fieldKey(["summary"])]: "  Robotics and controls student. ",
      [fieldKey(["experience", 0, "bullets"])]:
        "Built a robot arm.\n\n  Wrote unit tests.  \n",
    });
    expect(edited).toEqual({
      ...RESUME,
      summary: "Robotics and controls student.",
      experience: [
        {
          ...RESUME.experience[0],
          bullets: ["Built a robot arm.", "Wrote unit tests."],
        },
      ],
    });
    // The original is not changed.
    expect(RESUME.summary).toBe("Robotics student.");
    expect(RESUME.experience[0]?.bullets).toHaveLength(2);
  });

  test("FR-TLR-7 fields the student didn't touch stay exactly as they were", () => {
    const content = {
      summary: "Robotics student. ",
      skills: [" Python", "", "ROS"],
    };
    const untouched = Object.fromEntries(
      editableFields(content).map((f) => [fieldKey(f.path), f.value]),
    );
    expect(applyEdits(content, untouched)).toEqual(content);
  });

  test("FR-TLR-7 the note limit says what it allows", () => {
    expect(CHANGE_MESSAGES.noteTooLong).toBe(
      "Keep the note to 500 characters or fewer.",
    );
  });

  test("FR-TLR-7 keys that aren't fields are ignored", () => {
    expect(
      applyEdits(RESUME, { [fieldKey(["nope", 3])]: "x", junk: "y" }),
    ).toEqual(RESUME);
  });
});

describe("FR-TLR-5 unsupportedClaims", () => {
  test("FR-TLR-5 new numbers and names not in the profile or the original are flagged", () => {
    const edited = applyEdits(RESUME, {
      [fieldKey(["experience", 0, "bullets"])]:
        "Built a robot arm used by 500 customers at Initech.\nWrote tests in C++.",
    });
    expect(unsupportedClaims(RESUME, edited, PROFILE)).toEqual([
      "500",
      "Initech",
    ]);
  });

  test("FR-TLR-5 the word I is never a claim", () => {
    const edited = applyEdits(RESUME, {
      [fieldKey(["summary"])]: "Robotics student. Built tools I used daily.",
    });
    expect(unsupportedClaims(RESUME, edited, PROFILE)).toEqual([]);
  });

  test("FR-TLR-5 no new claims means no warning", () => {
    const edited = applyEdits(RESUME, {
      [fieldKey(["summary"])]: "Robotics student who wrote tests.",
    });
    expect(unsupportedClaims(RESUME, edited, PROFILE)).toEqual([]);
  });

  test("FR-TLR-5 each flagged word appears once", () => {
    const edited = applyEdits(RESUME, {
      [fieldKey(["summary"])]: "Initech, Initech and 3 more at Initech.",
    });
    expect(unsupportedClaims(RESUME, edited, PROFILE)).toEqual([
      "Initech",
      "3",
    ]);
  });
});

describe("FR-TLR-7 parseRedoNote", () => {
  test("FR-TLR-7 a note is trimmed and must say something", () => {
    expect(parseRedoNote("  Focus on robotics  ")).toEqual({
      ok: true,
      note: "Focus on robotics",
    });
    expect(parseRedoNote("   ")).toEqual({
      ok: false,
      error: CHANGE_MESSAGES.noteEmpty,
    });
  });

  test("FR-TLR-7 a note has a length limit", () => {
    expect(parseRedoNote("x".repeat(MAX_NOTE))).toMatchObject({ ok: true });
    expect(parseRedoNote("x".repeat(MAX_NOTE + 1))).toEqual({
      ok: false,
      error: CHANGE_MESSAGES.noteTooLong,
    });
  });
});
