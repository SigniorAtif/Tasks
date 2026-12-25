// Which tasks a list shows, and which are folded away (TaskList.tsx draws it).

import type { Profile, Task } from '@tasks/core';
import { todayFor } from '../lib/time.ts';

/** The tasks of one project, or of Misc (`null`). */
export const tasksIn = (tasks: readonly Task[], projectId: string | null): Task[] =>
  tasks.filter((task) => task.projectId === projectId);

export interface TaskSections {
  /** What's in the list: the open ones, and those closed today, struck through in place. */
  shown: Task[];
  /** Closed before today, the latest first: under the "Done" fold. */
  folded: Task[];
}

/**
 * Splits a list in the user's order. A task closed today stays where it was, so the day shows
 * what got done and a mis-tap is easy to find; the next day it folds away (ADR v1.0).
 */
export function taskSections(tasks: readonly Task[], profile: Profile, now: number): TaskSections {
  const today = todayFor(profile, now);
  const isOld = (task: Task) =>
    task.closedAt !== null && todayFor(profile, Date.parse(task.closedAt)) < today;
  return {
    shown: tasks.filter((task) => !isOld(task)),
    folded: tasks.filter(isOld).sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? '')),
  };
}
