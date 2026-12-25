// What the Tasks screen says about its projects (ProjectRows.tsx draws it).

import type { Project } from '@tasks/core';

/** The active projects and the archived ones, each in the user's order. */
export const projectSections = (projects: readonly Project[]) => ({
  active: projects.filter((project) => project.archivedAt === null),
  archived: projects.filter((project) => project.archivedAt !== null),
});

/** How far a project is: "2 of 5 done". Dropped tasks aren't counted. */
export function progressLabel({ taskCounts: { open, done } }: Project): string {
  const all = open + done;
  return all === 0 ? 'No tasks yet' : `${done} of ${all} done`;
}
