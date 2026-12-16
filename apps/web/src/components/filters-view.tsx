"use client";

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  FILTERS_MESSAGES,
  type FiltersField,
  type FiltersForm,
  POSTED_WITHIN_DAYS,
  formFromRow,
  intervalOptions,
  parseFilters,
} from "@/lib/filters";
import { cycleOptions, parseCycle, hasStarted } from "@/lib/coop-cycle";
import type { FiltersStore } from "@/lib/filters-store";
import { SETUP_DONE, startPath } from "@/lib/setup";

type Props = {
  /** The filters, or null when Supabase isn't configured. */
  store: FiltersStore | null;
  navigate: (path: string) => void;
  /** The clock, so tests can fix it. */
  now?: () => Date;
};

type View =
  { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready" };

type Note = { tone: "error" | "info"; message: string } | null;

const INPUT = "rounded-md border bg-background px-2 font-normal";

function intervalLabel(minutes: number): string {
  if (minutes % 60 !== 0) return `${minutes} minutes`;
  const hours = minutes / 60;
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

// FR-ONB-4: the student's own filters, saved once and editable later. Rules
// live in lib/filters.ts. Setup and Settings both open this page, so it does
// not send students with unfinished setup away.
export function FiltersView({
  store,
  navigate,
  now = () => new Date(),
}: Props) {
  const [view, setView] = useState<View>(
    store
      ? { kind: "loading" }
      : { kind: "error", message: FILTERS_MESSAGES.notSetUp },
  );
  const [form, setForm] = useState<FiltersForm>(() => formFromRow(null));
  const [errors, setErrors] = useState<Partial<Record<FiltersField, string>>>(
    {},
  );
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<Note>(null);

  const load = useCallback(async () => {
    if (!store) return;
    setView({ kind: "loading" });
    const loaded = await store.load().catch(() => ({ kind: "error" }) as const);
    if (loaded.kind === "signed-out") {
      navigate(startPath(false, SETUP_DONE));
      return;
    }
    if (loaded.kind === "error") {
      setView({ kind: "error", message: FILTERS_MESSAGES.loadFailed });
      return;
    }
    setForm(formFromRow(loaded.row));
    setView({ kind: "ready" });
  }, [store, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = (key: FiltersField) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setNote(null);
  };

  const submit = async () => {
    if (!store) return;
    const parsed = parseFilters(form);
    if (!parsed.ok) {
      setErrors(parsed.errors);
      setNote({ tone: "error", message: FILTERS_MESSAGES.fixErrors });
      return;
    }
    setErrors({});
    setNote(null);
    setSaving(true);
    const result = await store.save(parsed.row).catch(() => "error" as const);
    setSaving(false);
    if (result === "signed-out") {
      navigate(startPath(false, SETUP_DONE));
      return;
    }
    setNote(
      result === "ok"
        ? { tone: "info", message: FILTERS_MESSAGES.saved }
        : { tone: "error", message: FILTERS_MESSAGES.saveFailed },
    );
  };

  if (view.kind === "loading") {
    return <p className="text-muted-foreground">Loading your filters…</p>;
  }
  if (view.kind === "error") {
    return (
      <div className="space-y-4">
        <p role="alert" className="text-sm text-destructive">
          {view.message}
        </p>
        {store && (
          <Button variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        )}
      </div>
    );
  }

  const field = (key: FiltersField, label: string, input: ReactNode) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`filters-${key}`} className="text-sm font-medium">
        {label}
      </label>
      {input}
      {errors[key] && (
        <p id={`filters-${key}-error`} className="text-sm text-destructive">
          {errors[key]}
        </p>
      )}
    </div>
  );
  const a11y = (key: FiltersField) => ({
    id: `filters-${key}`,
    "aria-invalid": errors[key] ? true : undefined,
    "aria-describedby": errors[key] ? `filters-${key}-error` : undefined,
  });

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {field(
        "postedWithinDays",
        "Posted within",
        <select
          {...a11y("postedWithinDays")}
          className={`h-9 ${INPUT}`}
          value={form.postedWithinDays}
          onChange={(e) => set("postedWithinDays")(e.target.value)}
        >
          {POSTED_WITHIN_DAYS.map((d) => (
            <option key={d} value={String(d)}>
              Last {d} days
            </option>
          ))}
        </select>,
      )}

      {field(
        "excludeKeywords",
        "Keywords to skip",
        <textarea
          {...a11y("excludeKeywords")}
          rows={3}
          className={`py-1 ${INPUT}`}
          placeholder="senior, phd"
          value={form.excludeKeywords}
          onChange={(e) => set("excludeKeywords")(e.target.value)}
        />,
      )}

      {field(
        "excludeCompanies",
        "Companies to skip",
        <textarea
          {...a11y("excludeCompanies")}
          rows={3}
          className={`py-1 ${INPUT}`}
          placeholder="One per line, or separated by commas"
          value={form.excludeCompanies}
          onChange={(e) => set("excludeCompanies")(e.target.value)}
        />,
      )}

      {field(
        "checkIntervalMin",
        "Check for new postings every",
        <select
          {...a11y("checkIntervalMin")}
          className={`h-9 ${INPUT}`}
          value={form.checkIntervalMin}
          onChange={(e) => set("checkIntervalMin")(e.target.value)}
        >
          {intervalOptions(form.checkIntervalMin).map((m) => (
            <option key={m} value={String(m)}>
              {intervalLabel(m)}
            </option>
          ))}
        </select>,
      )}

      {field(
        "coopCycle",
        "Co-op cycle",
        <select
          {...a11y("coopCycle")}
          className={`h-9 ${INPUT}`}
          value={form.coopCycle}
          onChange={(e) => set("coopCycle")(e.target.value)}
        >
          {cycleOptions(form.coopCycle, now()).map((c) => (
            <option key={c} value={c}>
              {c === "" ? "Any cycle" : c}
            </option>
          ))}
        </select>,
      )}
      {(() => {
        const cycle = parseCycle(form.coopCycle);
        return cycle && hasStarted(cycle, now()) ? (
          <p className="text-sm text-muted-foreground">
            {FILTERS_MESSAGES.cycleStarted}
          </p>
        ) : null;
      })()}

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Quiet hours (optional)</legend>
        <p className="text-xs text-muted-foreground">
          No phone alerts between these times. Leave both empty for none.
        </p>
        <div className="flex gap-3">
          {field(
            "quietStart",
            "Quiet hours start",
            <input
              {...a11y("quietStart")}
              type="time"
              className={`h-9 ${INPUT}`}
              value={form.quietStart}
              onChange={(e) => set("quietStart")(e.target.value)}
            />,
          )}
          {field(
            "quietEnd",
            "Quiet hours end",
            <input
              {...a11y("quietEnd")}
              type="time"
              className={`h-9 ${INPUT}`}
              value={form.quietEnd}
              onChange={(e) => set("quietEnd")(e.target.value)}
            />,
          )}
        </div>
      </fieldset>

      <Button type="submit" disabled={saving}>
        Save filters
      </Button>
      {note &&
        (note.tone === "error" ? (
          <p role="alert" className="text-sm text-destructive">
            {note.message}
          </p>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {note.message}
          </p>
        ))}
    </form>
  );
}
