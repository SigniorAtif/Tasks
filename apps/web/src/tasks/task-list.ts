// Which tasks a list shows, and which are folded away (TaskList.tsx draws it).

import { formatEstimate, type Profile, type Task } from '@tasks/core';
import { dayLabel } from '../calendar/model/format.ts';
import { todayFor } from '../lib/time.ts';
import { checklistProgress } from './checklist.ts';

/** The line under a title: "Due Fri 8 Jan · 1h30m · 2 of 5 ticked". It says the same once the day has passed. */
export const taskSummary = ({ status, dueDate, estimateMinutes, checklist }: Task): string =>
  [
    status === 'dropped' && 'Dropped',
    dueDate !== null && `Due ${dayLabel(dueDate)}`,
    estimateMinutes !== null && formatEstimate(estimateMinutes),
    checklistProgress(checklist),
  ]
    .filter(Boolean)
    .join(' · ');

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
