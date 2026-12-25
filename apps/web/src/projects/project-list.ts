// What the Tasks screen says about its projects (ProjectRows.tsx draws it).

import type { Project } from '@tasks/core';

/** The active projects and the archived ones, each in the user's order. */
export const projectSections = (projects: readonly Project[]) => ({
  active: projects.filter((project) => project.archivedAt === null),
  archived: projects.filter((project) => project.archivedAt !== null),
});

/** How far a project is: "2 of 5 done", "2 of 5 done · 1 not saved". Dropped tasks aren't counted. */
export function progressLabel({ taskCounts: { open, done } }: Project, notSaved = 0): string {
  const all = open + done;
  const progress = all === 0 ? 'No tasks yet' : `${done} of ${all} done`;
  return notSaved === 0 ? progress : `${progress} · ${notSaved} not saved`;
}
