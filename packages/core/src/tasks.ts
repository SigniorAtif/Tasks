// Tasks and projects (ADR v1.0): things to do, each in one project or in Misc.

import type { ColorToken } from './palette.ts';
import type { Instant } from './types.ts';

/** Still to do, finished, or decided against. The last two are "closed". */
export const TASK_STATUSES = ['open', 'done', 'dropped'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** The most characters a task's title can have. */
export const MAX_TASK_TITLE = 300;

/** How many of the user's days a closed task stays in the list, after the day it was closed. */
export const CLOSED_TASK_DAYS = 7;

export interface Task {
  id: string;
  /** Counted per user from 1 and never reused. Shown as `T-42` (`taskRef`). */
  ref: number;
  /** `null` = in Misc. */
  projectId: string | null;
  title: string;
  status: TaskStatus;
  /** When it was finished or dropped, by the server's clock. `null` while it's open. */
  closedAt: Instant | null;
}

/** A named, coloured set of tasks. */
export interface Project {
  id: string;
  /** Unique among the user's active projects, capitals ignored. */
  name: string;
  colorToken: ColorToken;
  /** Out of sight since then, its tasks unchanged. `null` while it's active. */
  archivedAt: Instant | null;
  /** Counted on every read. Dropped tasks are in neither. */
  taskCounts: { open: number; done: number };
}

/** `T-42`: how a task's number is written, here and in commit messages. */
export const taskRef = (task: Pick<Task, 'ref'>): string => `T-${task.ref}`;
