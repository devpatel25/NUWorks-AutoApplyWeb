"use client";
// FR-TLR-1 profile editor. Rules live in lib/profile-form.ts and the shared
// Profile schema; this file only wires them to inputs.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  EMPTY_DRAFT,
  errorAt,
  loadSavedProfile,
  profileToDraft,
  saveProfileLocally,
  validateDraft,
  type FieldErrors,
  type ProfileDraft,
} from "@/lib/profile-form";

type Status = "idle" | "saving" | "saved" | "checked" | "failed";

// Reading window.localStorage throws when the browser blocks site storage.
const deviceStorage = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
type ListKey = "links" | "education" | "experience";

const NEW_ITEM = {
  links: { label: "", url: "" },
  education: {
    school: "",
    degree: "",
    field_of_study: "",
    start_date: "",
    end_date: "",
    gpa: "",
    coursework: "",
  },
  experience: {
    company: "",
    title: "",
    location: "",
    start_date: "",
    end_date: "",
    bullets: "",
  },
} satisfies { [K in ListKey]: ProfileDraft[K][number] };

export function ProfileForm() {
  const [draft, setDraft] = useState<ProfileDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<Status>("idle");

  useEffect(() => {
    const store = deviceStorage();
    const saved = store && loadSavedProfile(store);
    if (saved) setDraft(profileToDraft(saved));
  }, []);

  // Any edit clears "Saved", so unsaved changes never look saved.
  const edit = (update: (d: ProfileDraft) => ProfileDraft) => {
    setDraft(update);
    setStatus("idle");
  };
  const setContact = (key: keyof ProfileDraft["contact"], value: string) =>
    edit((d) => ({ ...d, contact: { ...d.contact, [key]: value } }));
  const setItem = <K extends ListKey>(
    list: K,
    index: number,
    patch: Partial<ProfileDraft[K][number]>,
  ) =>
    edit((d) => ({
      ...d,
      [list]: d[list].map((item, i) =>
        i === index ? { ...item, ...patch } : item,
      ),
    }));
  const addItem = (list: ListKey) =>
    edit((d) => ({ ...d, [list]: [...d[list], { ...NEW_ITEM[list] }] }));
  // Errors are keyed by position, so they'd point at the wrong entry after a removal.
  const removeItem = (list: ListKey, index: number) => {
    edit((d) => ({ ...d, [list]: d[list].filter((_, i) => i !== index) }));
    setErrors({});
  };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setStatus("idle");
    const checked = validateDraft(draft);
    if (!checked.ok) return setErrors(checked.errors);
    setErrors({});
    setStatus("saving");
    try {
      const res = await fetch("/api/profile", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(checked.profile),
      });
      if (res.status === 400) {
        const body: { field_errors?: FieldErrors } = await res.json();
        setErrors(body.field_errors ?? { _form: "Please check the form." });
        return setStatus("idle");
      }
      if (!res.ok) return setStatus("failed");
      const store = deviceStorage();
      setStatus(
        store && saveProfileLocally(store, checked.profile)
          ? "saved"
          : "checked",
      );
    } catch {
      setStatus("failed");
    }
  }

  const field = (
    path: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    extra: {
      type?: string;
      hint?: string;
      multiline?: boolean;
      placeholder?: string;
    } = {},
  ) => (
    <TextField
      key={path}
      path={path}
      label={label}
      value={value}
      onChange={onChange}
      error={errorAt(errors, path)}
      {...extra}
    />
  );

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8">
      <Section title="Contact">
        {field("contact.full_name", "Full name", draft.contact.full_name, (v) =>
          setContact("full_name", v),
        )}
        {field(
          "contact.email",
          "Email",
          draft.contact.email,
          (v) => setContact("email", v),
          { type: "email" },
        )}
        {field(
          "contact.phone",
          "Phone (optional)",
          draft.contact.phone,
          (v) => setContact("phone", v),
          { type: "tel" },
        )}
        {field(
          "contact.location",
          "Location (optional)",
          draft.contact.location,
          (v) => setContact("location", v),
        )}
      </Section>

      <Section title="Links" onAdd={() => addItem("links")} addLabel="Add link">
        {draft.links.map((link, i) => (
          <Item key={i} onRemove={() => removeItem("links", i)}>
            {field(`links.${i}.label`, "Label", link.label, (v) =>
              setItem("links", i, { label: v }),
            )}
            {field(
              `links.${i}.url`,
              "Web address",
              link.url,
              (v) => setItem("links", i, { url: v }),
              { type: "url", hint: "Starts with https://" },
            )}
          </Item>
        ))}
      </Section>

      <Section
        title="Education"
        onAdd={() => addItem("education")}
        addLabel="Add school"
      >
        {draft.education.map((e, i) => {
          const p = `education.${i}`;
          const set = (patch: Partial<ProfileDraft["education"][number]>) =>
            setItem("education", i, patch);
          return (
            <Item key={i} onRemove={() => removeItem("education", i)}>
              {field(`${p}.school`, "School", e.school, (v) =>
                set({ school: v }),
              )}
              {field(`${p}.degree`, "Degree", e.degree, (v) =>
                set({ degree: v }),
              )}
              {field(
                `${p}.field_of_study`,
                "Major (optional)",
                e.field_of_study,
                (v) => set({ field_of_study: v }),
              )}
              {field(
                `${p}.start_date`,
                "Start",
                e.start_date,
                (v) => set({ start_date: v }),
                {
                  type: "month",
                  placeholder: "YYYY-MM",
                },
              )}
              {field(
                `${p}.end_date`,
                "End (expected)",
                e.end_date,
                (v) => set({ end_date: v }),
                {
                  type: "month",
                  placeholder: "YYYY-MM",
                  hint: "Leave empty if you're not sure yet.",
                },
              )}
              {field(
                `${p}.gpa`,
                "GPA (optional)",
                e.gpa,
                (v) => set({ gpa: v }),
                {
                  hint: "On the 4.0 scale.",
                },
              )}
              {field(
                `${p}.coursework`,
                "Courses (optional)",
                e.coursework,
                (v) => set({ coursework: v }),
                { hint: "Separate with commas." },
              )}
            </Item>
          );
        })}
      </Section>

      <Section
        title="Experience"
        onAdd={() => addItem("experience")}
        addLabel="Add job"
      >
        {draft.experience.map((x, i) => {
          const p = `experience.${i}`;
          const set = (patch: Partial<ProfileDraft["experience"][number]>) =>
            setItem("experience", i, patch);
          return (
            <Item key={i} onRemove={() => removeItem("experience", i)}>
              {field(`${p}.company`, "Company", x.company, (v) =>
                set({ company: v }),
              )}
              {field(`${p}.title`, "Job title", x.title, (v) =>
                set({ title: v }),
              )}
              {field(`${p}.location`, "Location (optional)", x.location, (v) =>
                set({ location: v }),
              )}
              {field(
                `${p}.start_date`,
                "Start",
                x.start_date,
                (v) => set({ start_date: v }),
                {
                  type: "month",
                  placeholder: "YYYY-MM",
                },
              )}
              {field(
                `${p}.end_date`,
                "End",
                x.end_date,
                (v) => set({ end_date: v }),
                {
                  type: "month",
                  placeholder: "YYYY-MM",
                  hint: "Leave empty if you still work here.",
                },
              )}
              {field(
                `${p}.bullets`,
                "What you did",
                x.bullets,
                (v) => set({ bullets: v }),
                {
                  multiline: true,
                  hint: "One point per line, up to 10.",
                },
              )}
            </Item>
          );
        })}
      </Section>

      <Section title="Skills">
        {field(
          "skills",
          "Skills",
          draft.skills,
          (v) => edit((d) => ({ ...d, skills: v })),
          {
            multiline: true,
            hint: "Separate with commas, for example: Python, SQL, React.",
          },
        )}
      </Section>

      <p className="text-sm text-muted-foreground">
        Projects come from your GitHub and from projects you add by hand, in a
        later setup step.
      </p>

      <div className="space-y-2">
        {errors._form && (
          <p className="text-sm text-destructive">{errors._form}</p>
        )}
        {Object.keys(errors).length > 0 && (
          <p role="alert" className="text-sm text-destructive">
            Some fields need fixing. They're marked in red above.
          </p>
        )}
        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={status === "saving"}
        >
          {status === "saving" ? "Saving..." : "Save draft"}
        </Button>
        <Button type="button" variant="ghost" className="w-full">
          Clear draft
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {status === "saved" &&
            "Saved on this device. It moves to your account once sign-in is ready."}
          {status === "checked" &&
            "Your profile looks good, but this browser blocks saving on the device. Allow site storage to keep it."}
          {status === "failed" &&
            "Couldn't save. Check your connection and try again."}
        </p>
      </div>
    </form>
  );
}

function Section(props: {
  title: string;
  children: ReactNode;
  onAdd?: () => void;
  addLabel?: string;
}) {
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">{props.title}</h2>
      {props.children}
      {props.onAdd && (
        <Button type="button" variant="outline" onClick={props.onAdd}>
          {props.addLabel}
        </Button>
      )}
    </section>
  );
}

function Item(props: { children: ReactNode; onRemove: () => void }) {
  return (
    <div className="space-y-3 rounded-lg border p-4">
      {props.children}
      <Button type="button" variant="ghost" size="sm" onClick={props.onRemove}>
        Remove
      </Button>
    </div>
  );
}

function TextField(props: {
  path: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
  type?: string;
  hint?: string;
  multiline?: boolean;
  placeholder?: string;
}) {
  const id = props.path.replaceAll(".", "-");
  const describedBy =
    [props.hint && `${id}-hint`, props.error && `${id}-error`]
      .filter(Boolean)
      .join(" ") || undefined;
  // No `name` on purpose: a tap before the page's script loads would make the
  // browser submit the form itself and put the profile in the URL.
  const common = {
    id,
    value: props.value,
    placeholder: props.placeholder,
    "aria-invalid": props.error ? true : undefined,
    "aria-describedby": describedBy,
  };
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{props.label}</Label>
      {props.multiline ? (
        <Textarea
          {...common}
          onChange={(e) => props.onChange(e.target.value)}
        />
      ) : (
        <Input
          {...common}
          type={props.type ?? "text"}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
      {props.hint && (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {props.hint}
        </p>
      )}
      {props.error && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {props.error}
        </p>
      )}
    </div>
  );
}
