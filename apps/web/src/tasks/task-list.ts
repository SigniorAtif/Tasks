// Which tasks a list shows, and which are folded away (TaskList.tsx draws it).

import { localDateOf, type Profile, type Task } from '@tasks/core';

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
export function taskSections(
  tasks: readonly Task[],
  { tzid, dayBoundary }: Profile,
  now: number,
): TaskSections {
  const today = localDateOf(now, tzid, dayBoundary);
  const isOld = (task: Task) =>
    task.closedAt !== null && localDateOf(Date.parse(task.closedAt), tzid, dayBoundary) < today;
  return {
    shown: tasks.filter((task) => !isOld(task)),
    folded: tasks.filter(isOld).sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? '')),
  };
}
