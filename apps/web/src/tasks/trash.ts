// What the app says about restoring (ADR v1.0).

import { type DeletedProject, TRASH_DAYS } from '@tasks/core';
import { ApiError, describeError } from '../lib/api.ts';

/** Why something couldn't be restored. A taken name is the one the user can do something about. */
export function restoreProblem(name: string, error: unknown): string {
  const taken =
    error instanceof ApiError &&
    error.code === 'validation_failed' &&
    error.errors.some(({ path }) => path === 'name');
  return taken
    ? `Another project is called “${name}” now. Rename that one, then restore this.`
    : `Couldn't restore “${name}”. ${describeError(error).message}`;
}

/** What comes back with a project: "Project with 2 tasks". */
export function projectContents({ taskCount }: Pick<DeletedProject, 'taskCount'>): string {
  if (taskCount === 0) return 'Project with no tasks';
  return `Project with ${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}`;
}

export const TRASH_NOTE = `Tasks and projects stay here for ${TRASH_DAYS} days.`;
