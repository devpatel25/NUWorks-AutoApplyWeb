"use client";

import type { ProjectsStore } from "@/lib/projects-store";

type Props = {
  store: ProjectsStore | null;
  navigate: (path: string) => void;
};

// FR-TLR-8 red-phase stub: shows nothing.
export function ProjectsView({ store, navigate }: Props) {
  void store;
  void navigate;
  return null;
}
