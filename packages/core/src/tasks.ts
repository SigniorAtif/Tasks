// Tasks and projects (ADR v1.0): things to do, each in one project or in Misc.

import type { ColorToken } from './palette.ts';
import type { Instant, ISODate } from './types.ts';

/** Still to do, finished, or decided against. The last two are "closed". */
export const TASK_STATUSES = ['open', 'done', 'dropped'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** The most characters a task's title can have. */
export const MAX_TASK_TITLE = 300;

/** The most characters a task's notes can have. */
export const MAX_TASK_NOTES = 5_000;

/** The most items a task's checklist can have. */
export const MAX_CHECKLIST_ITEMS = 100;

/** How many days a deleted task or project can still be restored. */
export const TRASH_DAYS = 30;

/** How many of the user's days a closed task stays in the list, after the day it was closed. */
export const CLOSED_TASK_DAYS = 7;

/** One line of a task's checklist. Only a text and a tick: anything more is a task. */
export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Task {
  id: string;
  /** Counted per user from 1 and never reused. Shown as `T-42` (`taskRef`). */
  ref: number;
  /** `null` = in Misc. */
  projectId: string | null;
  title: string;
  notes: string | null;
  /** The day it's due. A plain date: it reads the same before and after. */
  dueDate: ISODate | null;
  estimateMinutes: number | null;
  status: TaskStatus;
  /** When it was finished or dropped, by the server's clock. `null` while it's open. */
  closedAt: Instant | null;
  /** In the order they were added. Ticking them all doesn't finish the task. */
  checklist: ChecklistItem[];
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

/** Something in "Recently deleted". */
export interface DeletedTask {
  id: string;
  ref: number;
  title: string;
  /** Its project is deleted too, so restoring puts the task in Misc. */
  projectDeleted: boolean;
  deletedAt: Instant;
}

export interface DeletedProject {
  id: string;
  name: string;
  colorToken: ColorToken;
  /** The tasks that went with it, and come back with it. */
  taskCount: number;
  deletedAt: Instant;
}

/** `T-42`: how a task's number is written, here and in commit messages. */
export const taskRef = (task: Pick<Task, 'ref'>): string => `T-${task.ref}`;
