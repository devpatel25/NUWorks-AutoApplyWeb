// FR-TLR-1 structured profile (the "base resume") and FR-TLR-8 manual project entries.
// Specs: setup-and-job-feed-design 5.2 and 5.5, tailor-to-submit-design 5.2 and 5.3.
// Stored in profiles.profile_json; snake_case so the Python agent shares the names.
// Projects are not in the profile: ticked GitHub repos and manual entries live in
// project_sources and feed the profile's Projects section (tailor spec 5.3).
import { z } from "zod";

// Postgres jsonb cannot store NUL.
const text = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^[^\u0000]*$/, "NUL characters are not allowed");
const required = (max: number) => text(max).regex(/\S/, "Required");
const optional = (max: number) => text(max).nullish();

// https only, a dotted host, no userinfo, no spaces (A03: links are rendered).
// Host labels start and end with a letter or digit; port is 1-65535.
const LABEL = "[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?";
const PORT =
  "(6553[0-5]|655[0-2][0-9]|65[0-4][0-9]{2}|6[0-4][0-9]{3}|[1-5][0-9]{4}|[1-9][0-9]{0,3})";
const httpsUrl = z
  .string()
  .max(2048)
  .regex(
    new RegExp(`^https://${LABEL}(\\.${LABEL})+(:${PORT})?([/?#]\\S*)?$`),
    "Must be an https:// web address",
  );

// Month precision, as on a resume.
const yearMonth = z
  .string()
  .regex(/^(19|20)[0-9]{2}-(0[1-9]|1[0-2])$/, "Use YYYY-MM");

// end_date null means current (or, for school, not finished). YYYY-MM strings
// sort the same as dates, so plain comparison is enough.
const dates = { start_date: yearMonth, end_date: yearMonth.nullable() };
const endNotBeforeStart = (v: {
  start_date: string;
  end_date: string | null;
}) => v.end_date === null || v.end_date >= v.start_date;
const endError = {
  path: ["end_date"],
  message: "End date is before start date",
};

const Education = z
  .strictObject({
    school: required(200),
    degree: required(200),
    field_of_study: optional(200),
    ...dates,
    gpa: z.number().min(0).max(4).nullish(),
    coursework: z.array(required(100)).max(30),
  })
  .refine(endNotBeforeStart, endError);

const Experience = z
  .strictObject({
    company: required(200),
    title: required(200),
    location: optional(100),
    ...dates,
    bullets: z.array(required(500)).min(1).max(10),
  })
  .refine(endNotBeforeStart, endError);

export const Profile = z.strictObject({
  contact: z.strictObject({
    full_name: required(100),
    email: z.email().max(254),
    phone: optional(40),
    location: optional(100),
  }),
  links: z
    .array(z.strictObject({ label: required(50), url: httpsUrl }))
    .max(10),
  education: z.array(Education).max(10),
  experience: z.array(Experience).max(20),
  skills: z
    .array(required(50))
    .max(100)
    // Flag the second copy, so the form can point at the box to remove.
    .superRefine((skills, ctx) => {
      const seen = new Set<string>();
      skills.forEach((skill, i) => {
        const key = skill.trim().toLowerCase();
        if (seen.has(key))
          ctx.addIssue({
            code: "custom",
            path: [i],
            message: "Duplicate skill",
          });
        seen.add(key);
      });
    }),
});
export type Profile = z.infer<typeof Profile>;

// FR-TLR-8: work not on GitHub, same fields as a ticked repo (tailor spec 5.3).
export const ManualProject = z.strictObject({
  title: required(200),
  what_built: required(2000),
  tech: z.array(required(50)).max(30),
  role: optional(200),
  links: z.array(httpsUrl).max(5),
});
export type ManualProject = z.infer<typeof ManualProject>;
